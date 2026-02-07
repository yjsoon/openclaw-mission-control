/**
 * OpenClaw Mission Control - Frontend Application
 */

const API_BASE = '';
let searchTimeout = null;

// ============================================================================
// Utilities
// ============================================================================

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatTime(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  
  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function formatSchedule(schedule) {
  if (!schedule) return 'Unknown';
  if (schedule.kind === 'cron') return schedule.expr || 'cron';
  if (schedule.kind === 'every') return `Every ${Math.round(schedule.everyMs / 60000)}m`;
  if (schedule.kind === 'at') return `At ${new Date(schedule.at).toLocaleString()}`;
  return JSON.stringify(schedule);
}

// ============================================================================
// Theme Management
// ============================================================================

function getSystemTheme() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getCurrentTheme() {
  return localStorage.getItem('theme') || 'auto';
}

function applyTheme(theme) {
  const root = document.documentElement;
  const icon = document.getElementById('theme-icon');
  
  if (theme === 'auto') {
    root.removeAttribute('data-theme');
    icon.textContent = '🔄';
  } else if (theme === 'dark') {
    root.setAttribute('data-theme', 'dark');
    icon.textContent = '🌙';
  } else {
    root.setAttribute('data-theme', 'light');
    icon.textContent = '☀️';
  }
}

function toggleTheme() {
  const current = getCurrentTheme();
  let next;
  
  // Cycle: auto → light → dark → auto
  if (current === 'auto') {
    next = 'light';
  } else if (current === 'light') {
    next = 'dark';
  } else {
    next = 'auto';
  }
  
  localStorage.setItem('theme', next);
  applyTheme(next);
}

// Listen for system theme changes
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (getCurrentTheme() === 'auto') {
    applyTheme('auto');
  }
});

// ============================================================================
// Navigation
// ============================================================================

function initNavigation() {
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.panel).classList.add('active');
      
      // Load data for the panel
      const panel = btn.dataset.panel;
      if (panel === 'activity') loadActivity();
      else if (panel === 'calendar') loadCron();
      else if (panel === 'memories') loadMemories();
    });
  });
}

// ============================================================================
// Activity Feed
// ============================================================================

async function loadActivity() {
  const container = document.getElementById('activity-content');
  container.innerHTML = '<div class="loading"><div class="spinner"></div><p>Loading activity...</p></div>';
  
  try {
    const res = await fetch(`${API_BASE}/api/activity?limit=50`);
    const data = await res.json();
    
    if (!data.activities || data.activities.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">📭</div>
          <p>No recent activity found</p>
        </div>
      `;
      return;
    }
    
    container.innerHTML = data.activities.map(activity => `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="activity-type ${activity.type}">${activity.type}</span>
            <span class="card-title" style="margin-left: 8px">${activity.session}</span>
            <span class="agent-badge">${activity.agent || ''}</span>
          </div>
          <span class="card-time">${formatTime(activity.timestamp)}</span>
        </div>
        <div class="card-content">
          ${activity.tools && activity.tools.length > 0 ? 
            activity.tools.map(t => `<span class="tool-badge">${t.tool}</span>`).join('') + 
            (activity.content && activity.content !== '(no text)' ? '<br>' + escapeHtml(activity.content) : '') : 
            escapeHtml(activity.content)}
        </div>
      </div>
    `).join('');
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error loading activity: ${e.message}</p></div>`;
  }
}

// ============================================================================
// Cron Jobs / Calendar
// ============================================================================

async function loadCron() {
  const container = document.getElementById('cron-content');
  container.innerHTML = '<div class="loading"><div class="spinner"></div><p>Loading cron jobs...</p></div>';
  
  try {
    const res = await fetch(`${API_BASE}/api/cron`);
    const data = await res.json();
    
    if (data.error && (!data.jobs || data.jobs.length === 0)) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">⚠️</div>
          <p>${escapeHtml(data.error)}</p>
        </div>
      `;
      return;
    }
    
    const jobs = data.jobs || [];
    
    if (jobs.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">📅</div>
          <p>No scheduled tasks</p>
        </div>
      `;
      return;
    }
    
    container.innerHTML = `
      <div class="cron-list">
        ${jobs.map(job => `
          <div class="cron-item">
            <div class="cron-item-header">
              <div class="cron-name">
                <span>⏰</span>
                <span>${escapeHtml(job.name || job.id || 'Unnamed Task')}</span>
                <span class="cron-enabled ${job.enabled !== false}">${job.enabled !== false ? 'Active' : 'Disabled'}</span>
                ${job.agentId ? `<span class="agent-badge">${escapeHtml(job.agentId)}</span>` : ''}
              </div>
              <span class="cron-schedule">${escapeHtml(formatSchedule(job.schedule))}</span>
            </div>
            ${job.state ? `
              <div class="cron-state">
                ${job.state.lastRunAtMs ? `Last: ${formatTime(new Date(job.state.lastRunAtMs).toISOString())}` : ''}
                ${job.state.nextRunAtMs ? ` • Next: ${new Date(job.state.nextRunAtMs).toLocaleString()}` : ''}
                ${job.state.lastStatus ? ` • Status: <span style="color: ${job.state.lastStatus === 'ok' ? 'var(--accent-green)' : 'var(--accent-orange)'}">${job.state.lastStatus}</span>` : ''}
              </div>
            ` : ''}
            ${job.payload ? `
              <div class="card-content" style="margin-top: 8px">
                ${escapeHtml((job.payload.text || job.payload.message || '').substring(0, 150))}${(job.payload.text || job.payload.message || '').length > 150 ? '...' : ''}
              </div>
            ` : ''}
          </div>
        `).join('')}
      </div>
    `;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error loading cron jobs: ${e.message}</p></div>`;
  }
}

// ============================================================================
// Search
// ============================================================================

function handleSearch(event) {
  const query = event.target.value.trim();
  const container = document.getElementById('search-results');
  
  if (searchTimeout) clearTimeout(searchTimeout);
  
  if (!query) {
    container.innerHTML = '';
    return;
  }
  
  searchTimeout = setTimeout(async () => {
    container.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    
    try {
      const res = await fetch(`${API_BASE}/api/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      
      if (!data.results || data.results.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon">🔍</div>
            <p>No results for "${escapeHtml(query)}"</p>
          </div>
        `;
        return;
      }
      
      container.innerHTML = data.results.map(result => `
        <div class="search-result" onclick="openFile('${escapeHtml(result.path)}', '${escapeHtml(result.file)}')">
          <div class="search-result-file">
            <span>📄</span>
            <span>${escapeHtml(result.file)}</span>
          </div>
          ${result.matches.map(m => `
            <div class="search-match">
              ${m.line ? `<span class="search-match-line">Line ${m.line}</span>` : ''}
              ${escapeHtml(m.text)}
            </div>
          `).join('')}
        </div>
      `).join('');
    } catch (e) {
      container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
    }
  }, 300);
}

// ============================================================================
// Memories
// ============================================================================

async function loadMemories() {
  const container = document.getElementById('memories-content');
  container.innerHTML = '<div class="loading"><div class="spinner"></div><p>Loading memories...</p></div>';
  
  try {
    const res = await fetch(`${API_BASE}/api/memories`);
    const data = await res.json();
    
    if (!data.files || data.files.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🧠</div>
          <p>No memory files found</p>
        </div>
      `;
      return;
    }
    
    container.innerHTML = `
      <div class="file-grid">
        ${data.files.map(file => `
          <div class="file-card" onclick="openFile('${escapeHtml(file.path)}', '${escapeHtml(file.name)}')">
            <div class="file-name">
              <span>📄</span>
              <span>${escapeHtml(file.name)}</span>
            </div>
            <div class="file-meta">
              ${formatSize(file.size)} • ${formatTime(file.modified)}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p>Error: ${e.message}</p></div>`;
  }
}

// ============================================================================
// File Modal
// ============================================================================

async function openFile(path, name) {
  const modal = document.getElementById('file-modal');
  const title = document.getElementById('modal-title');
  const content = document.getElementById('modal-content');
  
  title.textContent = name;
  content.textContent = 'Loading...';
  modal.classList.add('active');
  
  try {
    const res = await fetch(`${API_BASE}/api/file?path=${encodeURIComponent(path)}`);
    const data = await res.json();
    content.textContent = data.content || data.error || 'Empty file';
  } catch (e) {
    content.textContent = 'Error: ' + e.message;
  }
}

function closeModal() {
  document.getElementById('file-modal').classList.remove('active');
}

// Close modal on outside click
function initModal() {
  document.getElementById('file-modal').addEventListener('click', (e) => {
    if (e.target.id === 'file-modal') closeModal();
  });
  
  // Close on Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });
}

// ============================================================================
// Initialization
// ============================================================================

function init() {
  applyTheme(getCurrentTheme());
  initNavigation();
  initModal();
  loadActivity();
}

// Start the app when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
