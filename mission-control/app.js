'use strict';

const $ = id => document.getElementById(id);
const taskKey = 'pao.mission-control.tasks.v1';
const statuses = { queued: 'Queued', active: 'In progress', done: 'Complete' };
const priorities = ['low', 'normal', 'high'];
let tasks = [];
let refreshing = false;
let lastUpdated = null;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function showError(id, message) {
  $(id).textContent = message;
  $(id).hidden = !message;
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  $('refresh').disabled = true;
  try {
    const response = await fetch('/api/mission-control', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`Local status request failed (HTTP ${response.status}). Check the server logs and retry.`);
    const data = await response.json();
    for (const name of ['conversations', 'today', 'posts', 'unread']) {
      $(`count-${name}`).textContent = data.counts[name].toLocaleString();
    }
    const minutes = Math.floor(data.runtime.uptimeSeconds / 60);
    $('uptime').textContent = minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    $('memory').textContent = `${Math.round(data.runtime.memoryBytes / 1024 / 1024)} MiB`;
    $('node-version').textContent = data.runtime.nodeVersion;
    $('integrations').replaceChildren(...data.integrations.map(integration => {
      const card = element('div', undefined, 'integration');
      const heading = element('div');
      heading.append(element('span', integration.name), element('span', integration.state, 'badge'));
      card.append(heading, element('p', integration.detail));
      return card;
    }));
    $('activity-list').replaceChildren(...data.activity.map(event => {
      const item = element('li', undefined, 'activity-item');
      const content = element('div');
      const time = element('time', new Date(event.time).toLocaleString());
      time.dateTime = event.time;
      content.append(element('p', `${event.title} / ${event.channel}`), time);
      item.append(element('span', undefined, 'dot'), content);
      return item;
    }));
    if (!data.activity.length) {
      $('activity-list').append(element('li', 'No saved activity yet. Use Chat or Channel Studio to get started.', 'empty'));
    }
    lastUpdated = new Date(data.generatedAt).toLocaleTimeString();
    $('updated').textContent = `Updated ${lastUpdated}`;
    $('connection').textContent = 'Local server connected';
    $('connection').className = 'badge good';
    showError('status-error', '');
  } catch (error) {
    $('connection').textContent = lastUpdated ? 'Status stale' : 'Status unavailable';
    $('connection').className = 'badge warning';
    $('updated').textContent = lastUpdated ? `Last success ${lastUpdated}` : 'No status received';
    showError('status-error', `${error.message} ${lastUpdated ? 'Displayed server data is from the last successful refresh.' : 'Start node server.mjs, then refresh.'}`);
  } finally {
    refreshing = false;
    $('refresh').disabled = false;
  }
}

function readTasks() {
  const raw = localStorage.getItem(taskKey);
  if (raw === null) return [];
  const saved = JSON.parse(raw);
  if (!Array.isArray(saved) || !saved.every(task =>
    task !== null && typeof task === 'object'
    && typeof task.id === 'string' && task.id.length > 0
    && typeof task.title === 'string' && task.title.trim().length > 0 && task.title.length <= 160
    && Object.hasOwn(statuses, task.status) && priorities.includes(task.priority))
    || new Set(saved.map(task => task.id)).size !== saved.length) {
    throw new Error('Invalid task data');
  }
  return saved;
}

function loadTasks() {
  try {
    tasks = readTasks();
    showError('task-error', '');
    $('reset-tasks').hidden = true;
    renderTasks();
  } catch {
    showError('task-error', 'Saved missions could not be read. Allow browser storage or restore its data before editing. Existing storage has not been overwritten.');
    $('reset-tasks').hidden = false;
    for (const status of Object.keys(statuses)) {
      $(`${status}-tasks`).replaceChildren(element('p', 'Saved missions unavailable.', 'empty'));
      $(`${status}-count`).textContent = '--';
    }
    $('mission-count').textContent = 'Unavailable';
  }
}

function saveTasks(update, announcement, focusId) {
  let next;
  try {
    next = update(readTasks());
    localStorage.setItem(taskKey, JSON.stringify(next));
  } catch {
    showError('task-error', 'Mission not saved. Browser storage is unavailable, full, or contains unreadable data. No changes were applied. Reload to retry or recover the saved board.');
    renderTasks();
    return false;
  }
  tasks = next;
  showError('task-error', '');
  $('reset-tasks').hidden = true;
  renderTasks();
  $('task-announcement').textContent = announcement;
  if (focusId) $(focusId)?.focus();
  return true;
}

function renderTasks() {
  for (const [status, label] of Object.entries(statuses)) {
    const list = $(`${status}-tasks`);
    const matching = tasks.filter(task => task.status === status);
    $(`${status}-count`).textContent = matching.length;
    list.replaceChildren();
    for (const task of matching) {
      const card = element('article', undefined, 'task');
      const heading = element('h4', task.title);
      const actions = element('div', undefined, 'task-actions');
      const select = element('select');
      select.id = `status-${task.id}`;
      select.setAttribute('aria-label', `Status for ${task.title}`);
      for (const [value, text] of Object.entries(statuses)) {
        const option = element('option', text);
        option.value = value;
        select.append(option);
      }
      select.value = task.status;
      select.addEventListener('change', () => {
        const value = select.value;
        saveTasks(saved => saved.map(item => item.id === task.id ? { ...item, status: value } : item),
          `Mission moved to ${statuses[value]}.`, select.id);
      });
      const remove = element('button', 'Delete');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Delete ${task.title}`);
      remove.addEventListener('click', () => {
        if (window.confirm(`Delete mission "${task.title}"?`)) {
          saveTasks(saved => saved.filter(item => item.id !== task.id), 'Mission deleted.', 'task-title');
        }
      });
      actions.append(select, remove);
      card.append(element('span', `${task.priority} priority`, `priority ${task.priority}`), heading, actions);
      list.append(card);
    }
    if (!matching.length) list.append(element('p', `No missions ${label.toLowerCase()}.`, 'empty'));
  }
  $('mission-count').textContent = `${tasks.filter(task => task.status !== 'done').length} open`;
}

$('task-form').addEventListener('submit', event => {
  event.preventDefault();
  const title = $('task-title').value.trim();
  if (!title) {
    $('task-title').setCustomValidity('Enter a mission, not just spaces.');
    $('task-title').reportValidity();
    return;
  }
  const task = { id: crypto.randomUUID(), title, priority: $('task-priority').value, status: 'queued' };
  if (saveTasks(saved => [...saved, task], 'Mission added to the queue.', 'task-title')) {
    $('task-form').reset();
  }
});
$('task-title').addEventListener('input', () => $('task-title').setCustomValidity(''));
$('reset-tasks').addEventListener('click', () => {
  if (!window.confirm('Permanently remove this browser\'s unreadable mission board? This cannot be undone.')) return;
  try {
    localStorage.removeItem(taskKey);
    loadTasks();
  } catch {
    showError('task-error', 'Could not reset the board. Allow browser storage, then reload.');
  }
});
window.addEventListener('storage', event => {
  if (event.key === taskKey || event.key === null) loadTasks();
});
$('refresh').addEventListener('click', refresh);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
setInterval(() => { if (!document.hidden) refresh(); }, 30000);
loadTasks();
refresh();
