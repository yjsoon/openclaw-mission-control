#!/usr/bin/env node
/**
 * OpenClaw Mission Control - Lightweight Dashboard Server
 * Serves a dashboard to monitor activity, scheduled tasks, and search memories
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync, exec } = require('child_process');
const url = require('url');

const PORT = process.env.PORT || 3847;
const OPENCLAW_DIR = path.join(process.env.HOME, '.openclaw');
const WORKSPACE_DIR = path.join(OPENCLAW_DIR, 'workspace');
const AGENTS_DIR = path.join(OPENCLAW_DIR, 'agents');
const MEMORY_DIR = path.join(WORKSPACE_DIR, 'memory');

// Find all session directories under agents/*/sessions/
function getSessionDirs() {
  const dirs = [];
  try {
    if (fs.existsSync(AGENTS_DIR)) {
      const agents = fs.readdirSync(AGENTS_DIR);
      for (const agent of agents) {
        const sessionsDir = path.join(AGENTS_DIR, agent, 'sessions');
        if (fs.existsSync(sessionsDir)) {
          dirs.push({ agent, path: sessionsDir });
        }
      }
    }
  } catch (e) { /* ignore */ }
  return dirs;
}

// MIME types
const MIME_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

// Helper: send JSON response
function sendJSON(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(data));
}

// Helper: send error
function sendError(res, message, status = 500) {
  sendJSON(res, { error: message }, status);
}

// API: Get recent activity from session logs
function getActivity(limit = 50) {
  const activities = [];
  
  try {
    const sessionDirs = getSessionDirs();
    if (sessionDirs.length === 0) return activities;
    
    // Get all session files from all agents, sorted by modification time
    let allSessionFiles = [];
    for (const { agent, path: sessionsPath } of sessionDirs) {
      try {
        const files = fs.readdirSync(sessionsPath)
          .filter(f => f.endsWith('.jsonl'))
          .map(f => ({
            name: f,
            agent,
            path: path.join(sessionsPath, f),
            mtime: fs.statSync(path.join(sessionsPath, f)).mtime
          }));
        allSessionFiles.push(...files);
      } catch (e) { /* skip */ }
    }
    
    const sessionFiles = allSessionFiles
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 10); // Last 10 session files
    
    for (const file of sessionFiles) {
      try {
        const content = fs.readFileSync(file.path, 'utf8');
        const lines = content.trim().split('\n').slice(-100); // Last 100 lines per file
        
        for (const line of lines) {
          try {
            const entry = JSON.parse(line);
            
            // Handle OpenClaw session log format (type: "message" with nested message object)
            if (entry.type === 'message' && entry.message) {
              const msg = entry.message;
              
              if (msg.role === 'assistant' && msg.content) {
                const toolCalls = [];
                let textContent = '';
                
                // Parse content array
                if (Array.isArray(msg.content)) {
                  for (const item of msg.content) {
                    if (item.type === 'toolCall') {
                      toolCalls.push({
                        tool: item.name || 'unknown',
                        args: typeof item.arguments === 'string' 
                          ? item.arguments.substring(0, 100) 
                          : JSON.stringify(item.arguments || {}).substring(0, 100)
                      });
                    } else if (item.type === 'text') {
                      textContent += item.text || '';
                    }
                  }
                } else if (typeof msg.content === 'string') {
                  textContent = msg.content;
                }
                
                activities.push({
                  timestamp: entry.timestamp || file.mtime.toISOString(),
                  session: file.name.replace('.jsonl', '').substring(0, 8),
                  agent: file.agent || 'main',
                  type: toolCalls.length > 0 ? 'tool_use' : 'response',
                  content: textContent.substring(0, 200) || '(no text)',
                  tools: toolCalls
                });
              } else if (msg.role === 'user') {
                // Also capture user messages for context
                let textContent = '';
                if (Array.isArray(msg.content)) {
                  for (const item of msg.content) {
                    if (item.type === 'text') textContent += item.text || '';
                  }
                } else if (typeof msg.content === 'string') {
                  textContent = msg.content;
                }
                
                activities.push({
                  timestamp: entry.timestamp || file.mtime.toISOString(),
                  session: file.name.replace('.jsonl', '').substring(0, 8),
                  agent: file.agent || 'main',
                  type: 'user',
                  content: textContent.substring(0, 200) || '(no text)',
                  tools: []
                });
              }
            }
          } catch (e) { /* skip malformed lines */ }
        }
      } catch (e) { /* skip unreadable files */ }
    }
    
    // Sort by timestamp descending
    activities.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    
  } catch (e) {
    console.error('Error reading activity:', e);
  }
  
  return activities.slice(0, limit);
}

// API: Get scheduled cron jobs
function getCronJobs() {
  const openclawPath = '/Users/yingjie/.npm-global/bin/openclaw';
  
  try {
    const result = execSync(`${openclawPath} cron list --json 2>/dev/null`, { 
      encoding: 'utf8',
      timeout: 10000,
      env: { ...process.env, PATH: `${process.env.PATH}:/usr/local/bin:/opt/homebrew/bin` }
    });
    return JSON.parse(result);
  } catch (e) {
    // Fallback: read from cron state file
    try {
      const cronStatePath = path.join(OPENCLAW_DIR, 'cron-jobs.json');
      if (fs.existsSync(cronStatePath)) {
        const data = JSON.parse(fs.readFileSync(cronStatePath, 'utf8'));
        return { jobs: data.jobs || data, source: 'cron-jobs.json' };
      }
    } catch (e2) { /* ignore */ }
    
    // Fallback: try reading from gateway config
    try {
      const configPath = path.join(OPENCLAW_DIR, 'gateway.yaml');
      if (fs.existsSync(configPath)) {
        const yaml = fs.readFileSync(configPath, 'utf8');
        // Basic YAML parsing for cron section
        const cronMatch = yaml.match(/cron:\s*\n([\s\S]*?)(?=\n\w|$)/);
        if (cronMatch) {
          return { note: 'Parsed from config', raw: cronMatch[1] };
        }
      }
    } catch (e3) { /* ignore */ }
    
    return { jobs: [], error: 'Could not fetch cron jobs. Try: openclaw cron list' };
  }
}

// API: Search memories and documents
function searchMemories(query, limit = 20) {
  const results = [];
  if (!query) return results;
  
  const searchDirs = [
    MEMORY_DIR,
    WORKSPACE_DIR
  ];
  
  const searchFiles = [
    path.join(WORKSPACE_DIR, 'MEMORY.md'),
    path.join(WORKSPACE_DIR, 'TOOLS.md'),
    path.join(WORKSPACE_DIR, 'HEARTBEAT.md'),
  ];
  
  const queryLower = query.toLowerCase();
  
  // Search specific files
  for (const filePath of searchFiles) {
    try {
      if (fs.existsSync(filePath)) {
        const content = fs.readFileSync(filePath, 'utf8');
        if (content.toLowerCase().includes(queryLower)) {
          const lines = content.split('\n');
          const matchingLines = [];
          lines.forEach((line, idx) => {
            if (line.toLowerCase().includes(queryLower)) {
              matchingLines.push({ line: idx + 1, text: line.substring(0, 150) });
            }
          });
          if (matchingLines.length > 0) {
            results.push({
              file: path.basename(filePath),
              path: filePath,
              matches: matchingLines.slice(0, 5)
            });
          }
        }
      }
    } catch (e) { /* skip */ }
  }
  
  // Search memory directory
  try {
    if (fs.existsSync(MEMORY_DIR)) {
      const files = fs.readdirSync(MEMORY_DIR).filter(f => f.endsWith('.md'));
      for (const file of files) {
        try {
          const filePath = path.join(MEMORY_DIR, file);
          const content = fs.readFileSync(filePath, 'utf8');
          if (content.toLowerCase().includes(queryLower)) {
            const lines = content.split('\n');
            const matchingLines = [];
            lines.forEach((line, idx) => {
              if (line.toLowerCase().includes(queryLower)) {
                matchingLines.push({ line: idx + 1, text: line.substring(0, 150) });
              }
            });
            if (matchingLines.length > 0) {
              results.push({
                file: file,
                path: filePath,
                matches: matchingLines.slice(0, 5)
              });
            }
          }
        } catch (e) { /* skip */ }
      }
    }
  } catch (e) { /* skip */ }
  
  // Search session logs (last 5 files per agent for speed)
  try {
    const sessionDirs = getSessionDirs();
    for (const { agent, path: sessionsPath } of sessionDirs) {
      try {
        const sessionFiles = fs.readdirSync(sessionsPath)
          .filter(f => f.endsWith('.jsonl'))
          .slice(-3); // Last 3 per agent
        
        for (const file of sessionFiles) {
          try {
            const filePath = path.join(sessionsPath, file);
            const content = fs.readFileSync(filePath, 'utf8');
            if (content.toLowerCase().includes(queryLower)) {
              results.push({
                file: `${agent}/${file}`,
                path: filePath,
                type: 'session',
                matches: [{ text: `Session contains "${query}"` }]
              });
            }
          } catch (e) { /* skip */ }
        }
      } catch (e) { /* skip */ }
    }
  } catch (e) { /* skip */ }
  
  return results.slice(0, limit);
}

// API: Get memory files list
function getMemoryFiles() {
  const files = [];
  
  // Workspace files
  const workspaceFiles = ['MEMORY.md', 'TOOLS.md', 'HEARTBEAT.md', 'SOUL.md', 'USER.md', 'AGENTS.md'];
  for (const f of workspaceFiles) {
    const filePath = path.join(WORKSPACE_DIR, f);
    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      files.push({
        name: f,
        path: filePath,
        size: stat.size,
        modified: stat.mtime
      });
    }
  }
  
  // Memory directory files
  if (fs.existsSync(MEMORY_DIR)) {
    const memFiles = fs.readdirSync(MEMORY_DIR)
      .filter(f => f.endsWith('.md') || f.endsWith('.json'))
      .map(f => {
        const filePath = path.join(MEMORY_DIR, f);
        const stat = fs.statSync(filePath);
        return {
          name: `memory/${f}`,
          path: filePath,
          size: stat.size,
          modified: stat.mtime
        };
      });
    files.push(...memFiles);
  }
  
  return files.sort((a, b) => new Date(b.modified) - new Date(a.modified));
}

// API: Get file content
function getFileContent(filePath) {
  // Security: only allow files under workspace or sessions
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(OPENCLAW_DIR) && !resolved.startsWith(WORKSPACE_DIR)) {
    throw new Error('Access denied');
  }
  
  if (!fs.existsSync(resolved)) {
    throw new Error('File not found');
  }
  
  return fs.readFileSync(resolved, 'utf8');
}

// Request handler
const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  
  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return;
  }
  
  // API routes
  if (pathname.startsWith('/api/')) {
    try {
      switch (pathname) {
        case '/api/activity':
          const limit = parseInt(parsedUrl.query.limit) || 50;
          sendJSON(res, { activities: getActivity(limit) });
          break;
          
        case '/api/cron':
          sendJSON(res, getCronJobs());
          break;
          
        case '/api/search':
          const query = parsedUrl.query.q || '';
          sendJSON(res, { results: searchMemories(query) });
          break;
          
        case '/api/memories':
          sendJSON(res, { files: getMemoryFiles() });
          break;
          
        case '/api/file':
          const filePath = parsedUrl.query.path;
          if (!filePath) {
            sendError(res, 'Missing path parameter', 400);
          } else {
            try {
              const content = getFileContent(filePath);
              sendJSON(res, { content });
            } catch (e) {
              sendError(res, e.message, 404);
            }
          }
          break;
          
        case '/api/status':
          // Quick OpenClaw status
          try {
            const status = execSync('openclaw status --json 2>/dev/null', { 
              encoding: 'utf8', 
              timeout: 5000 
            });
            sendJSON(res, JSON.parse(status));
          } catch (e) {
            sendJSON(res, { status: 'unknown', error: e.message });
          }
          break;
          
        default:
          sendError(res, 'Not found', 404);
      }
    } catch (e) {
      sendError(res, e.message);
    }
    return;
  }
  
  // Static files
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.join(__dirname, filePath);
  
  // Security check
  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  
  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'text/plain';
  
  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404);
        res.end('Not found');
      } else {
        res.writeHead(500);
        res.end('Server error');
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    }
  });
});

const HOST = process.env.HOST || '0.0.0.0';

server.listen(PORT, HOST, () => {
  console.log(`🐙 OpenClaw Mission Control running at http://${HOST}:${PORT}`);
  console.log(`   Workspace: ${WORKSPACE_DIR}`);
  console.log(`   Agents:    ${AGENTS_DIR}`);
  
  // Show Tailscale IP if available
  try {
    const tailscaleIP = execSync('tailscale ip -4 2>/dev/null', { encoding: 'utf8' }).trim();
    if (tailscaleIP) {
      console.log(`   Tailscale: http://${tailscaleIP}:${PORT}`);
    }
  } catch (e) { /* no tailscale */ }
});
