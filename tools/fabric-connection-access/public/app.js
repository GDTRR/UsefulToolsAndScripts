const $ = (selector) => document.querySelector(selector);
const gatewayTypes = new Set(['OnPremisesGateway', 'VirtualNetworkGateway', 'StreamingVirtualNetworkGateway']);
const guid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const selected = new Set();
let connections = [];
let token;
let busy = false;
let loaded = false;
let accessConnections = [];

function message(text, error = false) {
  $('#status').textContent = text;
  $('#status').classList.toggle('error', error);
}

async function post(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Local-Token': token },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

async function fetchLog() {
  const response = await fetch('/api/log', {
    headers: { 'X-Local-Token': token },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  const list = $('#running-log');
  list.replaceChildren();
  for (const event of data.events) {
    const li = document.createElement('li');
    li.textContent = event.message;
    li.className = event.type === 'failed' ? 'error' :
      event.type === 'added' || event.type === 'already_has_access' ? 'success' : '';
    list.append(li);
  }
}

function matches(connection) {
  const filter = $('#type-filter').value;
  if (filter === 'gateway' && !gatewayTypes.has(connection.connectivityType)) return false;
  if (filter === 'cloud' && connection.connectivityType !== 'ShareableCloud') return false;
  const search = $('#search').value.trim().toLowerCase();
  return [connection.displayName, connection.id, connection.gatewayId, connection.connectivityType,
    connection.connectionDetails?.type, connection.connectionDetails?.path]
    .some((value) => String(value || '').toLowerCase().includes(search));
}

function update() {
  const visible = connections.filter(matches);
  const eligible = visible.filter((item) => item.assignable);
  const selectedVisible = eligible.filter((item) => selected.has(item.id)).length;
  const list = $('#connections');
  list.replaceChildren();
  for (const item of visible) {
    const row = document.createElement('tr');
    const checkCell = row.insertCell();
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = selected.has(item.id);
    checkbox.disabled = busy || !item.assignable;
    checkbox.setAttribute('aria-label', `Select ${item.displayName || item.id}`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selected.add(item.id); else selected.delete(item.id);
      update();
    });
    checkCell.append(checkbox);
    const nameCell = row.insertCell();
    const name = document.createElement('strong');
    name.textContent = item.displayName || '(Unnamed connection)';
    const details = document.createElement('small');
    details.textContent = [item.connectionDetails?.type, item.connectionDetails?.path, item.id].filter(Boolean).join(' · ');
    nameCell.append(name, details);
    row.insertCell().textContent = item.connectivityType || 'Unknown';
    row.insertCell().textContent = item.myRole || 'Not reported';
    list.append(row);
  }
  if (!visible.length) {
    const row = list.insertRow();
    const cell = row.insertCell();
    cell.colSpan = 4;
    cell.className = 'empty';
    cell.textContent = loaded ? 'No matching connections.' : 'Load connections to begin.';
  }
  $('#counts').textContent = loaded ? `${visible.length} shown · ${selected.size} selected (including hidden)` : 'No connections loaded';
  $('#select-visible').disabled = busy || eligible.length === 0;
  $('#select-visible').checked = eligible.length > 0 && selectedVisible === eligible.length;
  $('#select-visible').indeterminate = selectedVisible > 0 && selectedVisible < eligible.length;
  $('#search').disabled = busy || !loaded;
  $('#type-filter').disabled = busy || !loaded;
  $('#load').disabled = busy;
  $('#user-id').disabled = busy;
  $('#submit').disabled = busy || selected.size === 0;
  $('#access-user-id').disabled = busy;
  $('#check-access').disabled = busy || !loaded;
  $('#access-search').disabled = busy || accessConnections.length === 0;
}

$('#load').addEventListener('click', async () => {
  busy = true;
  loaded = false;
  connections = [];
  selected.clear();
  $('#results').replaceChildren();
  $('#running-log').replaceChildren();
  message('Loading connections from Fabric…');
  update();
  try {
    const data = await post('/api/connections', {});
    connections = data.connections;
    loaded = true;
    message(`Loaded ${connections.length} accessible connections.`);
  } catch (error) {
    message(error.message, true);
  } finally {
    busy = false;
    update();
  }
});

$('#search').addEventListener('input', update);
$('#type-filter').addEventListener('change', update);
$('#select-visible').addEventListener('change', (event) => {
  for (const item of connections.filter(matches).filter((item) => item.assignable)) {
    if (event.target.checked) selected.add(item.id); else selected.delete(item.id);
  }
  update();
});

$('#assign').addEventListener('submit', async (event) => {
  event.preventDefault();
  const userId = $('#user-id').value.trim();
  if (!guid.test(userId)) return message('Enter a valid Microsoft Entra user object ID.', true);
  const chosen = connections.filter((item) => selected.has(item.id));
  if (!chosen.length) return message('Select at least one shareable connection.', true);
  const names = chosen.map((item) => `• ${item.displayName || item.id} (${item.id})`).join('\n');
  if (!window.confirm(`Add user ${userId} with the User role to these ${chosen.length} connections?\n\n${names}`)) return;
  busy = true;
  $('#results').replaceChildren();
  $('#running-log').replaceChildren();
  message(`Adding user to ${chosen.length} connections. Keep this page open; this may take a while.`);
  const logPoll = setInterval(() => {
    fetchLog().catch(() => {});
  }, 500);
  update();
  try {
    const { results } = await post('/api/assign', { userId, connectionIds: chosen.map((item) => item.id) });
    await fetchLog();
    let successes = 0;
    for (const result of results) {
      const item = chosen.find((connection) => connection.id.toLowerCase() === result.id);
      const li = document.createElement('li');
      const outcome = result.alreadyHasAccess
        ? `Already has ${result.role || 'User'} access`
        : result.success ? 'Added' : result.error;
      li.textContent = `${item?.displayName || result.id} (${result.id}): ${outcome}`;
      li.className = result.success ? 'success' : 'error';
      $('#results').append(li);
      if (result.success) {
        successes++;
        if (item) selected.delete(item.id);
      }
    }
    const alreadyHasAccess = results.filter((result) => result.alreadyHasAccess).length;
    const added = successes - alreadyHasAccess;
    message(`Finished: ${added} added; ${alreadyHasAccess} already had access; ${results.length - successes} failed. Failed selections remain selected.`, successes !== results.length);
  } catch (error) {
    message(`Request failed: ${error.message}. Some assignments may have completed; verify in Fabric before retrying.`, true);
  } finally {
    clearInterval(logPoll);
    await fetchLog().catch(() => {});
    busy = false;
    update();
  }
});

function updateAccessResults() {
  const search = $('#access-search').value.trim().toLowerCase();
  const matches = accessConnections.filter((item) =>
    [item.displayName, item.id, item.gatewayId, item.connectivityType, item.connectionDetails?.type, item.connectionDetails?.path]
      .some((value) => String(value || '').toLowerCase().includes(search)));
  const list = $('#access-results');
  list.replaceChildren();
  for (const item of matches) {
    const row = document.createElement('tr');
    const nameCell = row.insertCell();
    const name = document.createElement('strong');
    name.textContent = item.displayName || '(Unnamed connection)';
    const details = document.createElement('small');
    details.textContent = [item.connectionDetails?.type, item.connectionDetails?.path].filter(Boolean).join(' · ');
    nameCell.append(name, details);
    row.insertCell().textContent = item.id;
    row.insertCell().textContent = item.connectivityType || 'Unknown';
    row.insertCell().textContent = item.role || 'User';
    list.append(row);
  }
  if (!matches.length) {
    const row = list.insertRow();
    const cell = row.insertCell();
    cell.colSpan = 4;
    cell.className = 'empty';
    cell.textContent = accessConnections.length
      ? 'No matching connections.'
      : 'No connections found with that user role.';
  }
  $('#access-status').textContent = `${matches.length} of ${accessConnections.length} access results shown.`;
}

$('#access-search').addEventListener('input', updateAccessResults);

$('#check-access').addEventListener('click', async () => {
  const userId = $('#access-user-id').value.trim();
  if (!guid.test(userId)) {
    $('#access-status').textContent = 'Enter a valid Microsoft Entra user object ID.';
    $('#access-status').className = 'error';
    return;
  }
  busy = true;
  accessConnections = [];
  $('#access-results').replaceChildren();
  $('#access-status').className = '';
  $('#access-status').textContent = 'Checking role assignments…';
  update();
  try {
    const data = await post('/api/access', { userId });
    accessConnections = data.connections.filter((item) => !item.error);
    const errorCount = data.connections.length - accessConnections.length;
    $('#access-status').textContent = `Found ${accessConnections.length} connections with access.${errorCount ? ` ${errorCount} lookups failed.` : ''}`;
    $('#access-search').value = '';
  } catch (error) {
    $('#access-status').textContent = error.message;
    $('#access-status').className = 'error';
  } finally {
    busy = false;
    updateAccessResults();
    update();
  }
});

try {
  const response = await fetch('/api/session');
  if (!response.ok) throw new Error(`Local session failed (${response.status}).`);
  token = (await response.json()).token;
} catch (error) {
  busy = true;
  message(error.message, true);
}
update();
