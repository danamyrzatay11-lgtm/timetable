// ── Utilities ─────────────────────────────────────────────────────────────
const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь',
                 'Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const MONTHS_GEN = ['января','февраля','марта','апреля','мая','июня',
                     'июля','августа','сентября','октября','ноября','декабря'];
const DAYS_FULL = ['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота'];

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
}
function formatMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  return `${MONTHS[mo-1]} ${y}`;
}
function formatDate(dateStr) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const date = new Date(y, mo-1, d);
  return `${DAYS_FULL[date.getDay()]}, ${d} ${MONTHS_GEN[mo-1]}`;
}
function isToday(d) { return d === new Date().toISOString().slice(0,10); }
function isPast(d)  { return d < new Date().toISOString().slice(0,10); }
function prevMonth(m) {
  const [y,mo] = m.split('-').map(Number);
  const d = new Date(y, mo-2, 1);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
}
function nextMonth(m) {
  const [y,mo] = m.split('-').map(Number);
  const d = new Date(y, mo, 1);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
}
function roleLabel(r) { return r === 'engineer' ? 'Инженер техподдержки' : 'Коуч'; }
function roleEmoji(r) { return r === 'engineer' ? '⚙️' : '🎯'; }
function statusLabel(s) {
  return {scheduled:'Запланировано', completed:'Проведено', cancelled:'Отменено'}[s] || s;
}
function fmtMoney(n) { return n.toLocaleString('ru-RU') + ' ₸'; }

function toast(msg, type = 'default') {
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

// ── API ───────────────────────────────────────────────────────────────────
const api = {
  async get(url)       { return (await fetch(url)).json(); },
  async post(url, data) {
    const r = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data) });
    return r.json();
  },
  async put(url, data) {
    const r = await fetch(url, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data) });
    return r.json();
  },
  async del(url) { return (await fetch(url, {method:'DELETE'})).json(); }
};

// ── Session persistence ───────────────────────────────────────────────────
const SESSION_KEY = 'tt_session';
const SESSION_TTL = 24 * 60 * 60 * 1000; // 24 часа

function saveSession(user) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ user, ts: Date.now() }));
}
function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}
function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const { user, ts } = JSON.parse(raw);
    if (Date.now() - ts > SESSION_TTL) { clearSession(); return null; }
    return user;
  } catch { return null; }
}

// ── State ─────────────────────────────────────────────────────────────────
let S = {
  view: 'admin',
  user: { role: 'admin', name: 'Руководитель' },
  tab: 'schedule',
  month: currentMonth(),
  staff: [], sessions: [], comments: [], groups: [],
  whatsapp: '',
  openComments: new Set(),
};

// ── Data ──────────────────────────────────────────────────────────────────
async function loadAll() {
  const [staff, sessions, comments, groups, cfg] = await Promise.all([
    api.get('/api/staff'), api.get('/api/sessions'),
    api.get('/api/comments'), api.get('/api/groups'),
    api.get('/api/config'),
  ]);
  S.staff = staff; S.sessions = sessions;
  S.comments = comments; S.groups = groups;
  S.whatsapp = cfg.whatsappNumber || '';
}
async function reload() { await loadAll(); render(); }

// ── Router ────────────────────────────────────────────────────────────────
function render() {
  document.getElementById('app').innerHTML = renderAdmin();
  attachEvents();
}

// ── Public view (read-only) ───────────────────────────────────────────────
function renderPublic() {
  const tabContent = S.tab === 'calendar' ? renderCalendarTab() : renderPublicListTab();
  return `
    <div class="page">
      <div class="header">
        <div>
          <div style="font-size:1.05rem;font-weight:600">Школа вайбкодинга</div>
          <div class="subtitle">Расписание занятий</div>
        </div>
        <button class="btn btn-ghost btn-sm" data-action="admin-login" title="Вход для администратора">🔐</button>
      </div>
      <div class="content">
        <div class="tabs">
          <button class="tab ${S.tab==='calendar'?'active':''}" data-action="tab" data-tab="calendar">🗓 Календарь</button>
          <button class="tab ${S.tab==='schedule'?'active':''}" data-action="tab" data-tab="schedule">📅 Список</button>
        </div>
        ${tabContent}
      </div>
    </div>`;
}

function renderPublicListTab() {
  const filtered = S.sessions
    .filter(s => s.date.startsWith(S.month))
    .sort((a,b) => (a.date+a.startTime).localeCompare(b.date+b.startTime));
  const list = filtered.length
    ? filtered.map(s => renderSessionCard(s, false, true)).join('')
    : `<div class="empty"><div class="empty-icon">📭</div><p>Занятий в этом месяце нет</p></div>`;
  return `
    ${renderMonthNav()}
    <div class="section-header">
      <div class="section-title">Занятия</div>
      <span class="count-badge">${filtered.length}</span>
    </div>
    <div class="session-list">${list}</div>`;
}

// ── Session card ──────────────────────────────────────────────────────────
function renderSessionCard(session, isAdmin, readOnly = false) {
  const assigned = S.staff.filter(m => session.staffIds.includes(m.id));
  const others   = isAdmin ? [] : assigned.filter(m => m.id !== S.user?.id);
  const myComment = !isAdmin && !readOnly && S.comments.find(c => c.sessionId === session.id && c.staffId === S.user?.id);
  const allComments = S.comments.filter(c => c.sessionId === session.id);
  const isOpen = S.openComments.has(session.id);

  const sc = session.status === 'cancelled' ? 'cancelled' :
             session.status === 'completed'  ? 'completed' :
             isToday(session.date) ? 'today' :
             isPast(session.date)  ? 'past'  : '';

  const staffTags = assigned.map(m =>
    `<span class="meta-tag" style="background:${m.role==='engineer'?'var(--engineer-light)':'var(--coach-light)'};color:${m.role==='engineer'?'var(--engineer)':'var(--coach)'}">${roleEmoji(m.role)} ${m.name}</span>`
  ).join('');

  let actions = '';
  if (readOnly) {
    actions = '';
  } else if (isAdmin) {
    actions = `
      <div class="session-actions">
        <select class="status-select" data-action="change-status" data-id="${session.id}">
          <option value="scheduled" ${session.status==='scheduled'?'selected':''}>Запланировано</option>
          <option value="completed" ${session.status==='completed'?'selected':''}>Проведено</option>
          <option value="cancelled" ${session.status==='cancelled'?'selected':''}>Отменено</option>
        </select>
        <button class="btn btn-sm btn-ghost" data-action="edit-session" data-id="${session.id}">✏️ Изменить</button>
        <button class="btn btn-sm btn-danger" data-action="delete-session" data-id="${session.id}">🗑 Удалить</button>
        ${allComments.length ? `<span style="font-size:.75rem;color:var(--warning);margin-left:auto">💬 ${allComments.length} комм.</span>` : ''}
      </div>`;
  }

  return `
    <div class="session-card ${sc}">
      <div class="session-top">
        <div>
          <div class="session-date">${formatDate(session.date)}</div>
          <div class="session-title">${session.topic || session.group}</div>
        </div>
        <span class="session-time">${session.startTime}–${session.endTime}</span>
      </div>
      <div class="session-meta">
        <span class="meta-tag group">👥 ${session.group}</span>
        ${session.topic && session.topic !== session.group ? `<span class="meta-tag">📚 ${session.topic}</span>` : ''}
        ${staffTags}
        <span class="meta-tag">${statusLabel(session.status)}</span>
      </div>
      ${actions}
    </div>`;
}

// ── Admin view ────────────────────────────────────────────────────────────
function renderAdmin() {
  const isCalendar = !['groups','staff','report','comments','settings'].includes(S.tab);
  const tabContent = isCalendar ? renderCalendarTab() :
    S.tab === 'groups'   ? renderGroupsTab()   :
    S.tab === 'staff'    ? renderStaffTab()     :
    S.tab === 'report'   ? renderReportTab()    :
    S.tab === 'comments' ? renderCommentsTab()  :
                           renderSettingsTab();

  return `
    <div class="page">
      <div class="header">
        ${!isCalendar ? `<button class="back-btn" data-action="go-tab" data-tab="calendar">← Назад</button>` : ''}
        <div>
          <div style="font-size:1.05rem;font-weight:600">Школа вайбкодинга</div>
          <div class="subtitle">${isCalendar ? 'Расписание' : ({groups:'Группы',staff:'Сотрудники',report:'Отчёт',comments:'Комментарии',settings:'Настройки'}[S.tab])}</div>
        </div>
        ${isCalendar ? `<button class="btn btn-ghost btn-sm" data-action="open-menu" title="Меню">⚙️</button>` : ''}
      </div>
      <div class="content">
        ${tabContent}
      </div>
    </div>`;
}

// ── Calendar tab ──────────────────────────────────────────────────────────
function renderCalendarTab() {
  const [year, month] = S.month.split('-').map(Number);
  const firstDow = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const startOffset = firstDow === 0 ? 6 : firstDow - 1; // Mon=0
  const today = new Date().toISOString().slice(0, 10);
  const monthSessions = S.sessions.filter(s => s.date.startsWith(S.month));

  const DAY_HEADERS = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];

  const renderCell = (day) => {
    if (!day) return `<div class="cal-cell cal-empty"></div>`;
    const dateStr = `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    const daySessions = monthSessions
      .filter(s => s.date === dateStr)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const isToday = dateStr === today;
    const isPast  = dateStr < today;

    const cards = daySessions.map(s => {
      const engineers = S.staff.filter(m => s.staffIds.includes(m.id) && m.role === 'engineer');
      const coaches   = S.staff.filter(m => s.staffIds.includes(m.id) && m.role === 'coach');
      const group     = S.groups.find(g => g.name === s.group);
      const cls = s.status === 'cancelled' ? 'cal-cancelled' : s.status === 'completed' ? 'cal-completed' : '';
      return `
        <div class="cal-session ${cls}">
          <div class="cal-s-time">${s.startTime}–${s.endTime}</div>
          <div class="cal-s-group">👥 ${s.group}${group ? ' · ' + group.size + ' чел.' : ''}</div>
          ${(s.city || s.location) ? `<div class="cal-s-loc">📍 ${[s.city, s.location].filter(Boolean).join(', ')}</div>` : ''}
          ${engineers.length ? `<div class="cal-s-staff cal-eng">⚙️ ${engineers.map(m => m.name).join(', ')}</div>` : ''}
          ${coaches.length   ? `<div class="cal-s-staff cal-coa">🎯 ${coaches.map(m => m.name).join(', ')}</div>`   : ''}
        </div>`;
    }).join('');

    return `
      <div class="cal-cell cal-clickable ${isToday ? 'cal-today' : ''} ${isPast ? 'cal-past' : ''}"
           data-action="open-day" data-date="${dateStr}">
        <div class="cal-day-num ${isToday ? 'cal-today-num' : ''}">${day}</div>
        ${cards}
      </div>`;
  };

  const cells = [
    ...Array(startOffset).fill(null),
    ...Array.from({length: daysInMonth}, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);

  const rows = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));

  return `
    ${renderMonthNav()}
    <div class="cal-grid">
      ${DAY_HEADERS.map(d => `<div class="cal-header-cell">${d}</div>`).join('')}
      ${rows.map(row => row.map(renderCell).join('')).join('')}
    </div>`;
}

// ── Schedule tab ──────────────────────────────────────────────────────────
function renderScheduleTab() {
  const filtered = S.sessions
    .filter(s => s.date.startsWith(S.month))
    .sort((a,b) => (a.date+a.startTime).localeCompare(b.date+b.startTime));

  const list = filtered.length ? filtered.map(s => renderSessionCard(s, true)).join('') :
    `<div class="empty"><div class="empty-icon">📭</div><p>Занятий в этом месяце нет.<br>Добавьте первое занятие!</p></div>`;

  return `
    ${renderMonthNav()}
    <div style="display:flex;justify-content:flex-end;margin-bottom:16px">
      <button class="btn btn-primary" data-action="add-session">+ Добавить занятие</button>
    </div>
    <div class="section-header">
      <div class="section-title">Занятия</div>
      <span class="count-badge">${filtered.length}</span>
    </div>
    <div class="session-list">${list}</div>`;
}

// ── Groups tab ────────────────────────────────────────────────────────────
function renderGroupsTab() {
  const cards = S.groups.map(g => {
    const assigned  = S.staff.filter(m => (g.staffIds||[]).includes(m.id));
    const engineers = assigned.filter(m => m.role === 'engineer');
    const coaches   = assigned.filter(m => m.role === 'coach');
    const count = S.sessions.filter(s => s.group === g.name && s.date.startsWith(S.month)).length;
    return `
      <div class="group-card">
        <div class="gc-top">
          <div>
            <div class="gc-name">🏫 ${g.name}</div>
            <div class="gc-size">${g.size||20} учеников · ${count} занятий в ${formatMonth(S.month)}</div>
          </div>
          <div class="sm-actions">
            <button class="btn btn-sm btn-ghost" data-action="edit-group" data-id="${g.id}">✏️</button>
            <button class="btn btn-sm btn-danger" data-action="delete-group" data-id="${g.id}">🗑</button>
          </div>
        </div>
        <div class="gc-staff">
          ${engineers.filter(m=>!m.isReserve).map(m=>`<span class="gc-tag engineer">${roleEmoji('engineer')} ${m.name}</span>`).join('')}
          ${coaches.filter(m=>!m.isReserve).map(m=>`<span class="gc-tag coach">${roleEmoji('coach')} ${m.name}</span>`).join('')}
          ${engineers.filter(m=>m.isReserve).map(m=>`<span class="gc-tag engineer reserve">${roleEmoji('engineer')} ${m.name} <span class="gc-reserve-mark">запасной</span></span>`).join('')}
          ${coaches.filter(m=>m.isReserve).map(m=>`<span class="gc-tag coach reserve">${roleEmoji('coach')} ${m.name} <span class="gc-reserve-mark">запасной</span></span>`).join('')}
          ${!assigned.length ? '<span class="gc-tag empty">Сотрудники не назначены</span>' : ''}
        </div>
      </div>`;
  }).join('');

  return `
    <div style="display:flex;justify-content:flex-end;margin-bottom:16px">
      <button class="btn btn-primary" data-action="add-group">+ Добавить группу</button>
    </div>
    ${S.groups.length ? cards : `<div class="empty"><div class="empty-icon">🏫</div><p>Групп пока нет. Добавьте первую!</p></div>`}`;
}

// ── Staff tab ─────────────────────────────────────────────────────────────
function renderStaffTab() {
  const mkCard = m => `
    <div class="staff-manage-card ${m.role} ${m.isReserve ? 'is-reserve' : ''}">
      <div class="sm-avatar">${roleEmoji(m.role)}</div>
      <div class="sm-info">
        <div class="sm-name">
          ${m.name}
          ${m.isReserve ? '<span class="reserve-badge">Запасной</span>' : ''}
        </div>
        <div class="sm-rate">${roleLabel(m.role)} · ${fmtMoney(m.ratePerSession)} за занятие${m.phone ? ` · 📱 ${m.phone}` : ''}</div>
      </div>
      <div class="sm-actions">
        <button class="btn btn-sm btn-ghost" data-action="edit-staff" data-id="${m.id}">✏️</button>
        <button class="btn btn-sm btn-danger" data-action="delete-staff" data-id="${m.id}">🗑</button>
      </div>
    </div>`;

  const section = (role, label) => {
    const primary = S.staff.filter(m => m.role === role && !m.isReserve);
    const reserve = S.staff.filter(m => m.role === role &&  m.isReserve);
    if (!primary.length && !reserve.length) return '';
    return `
      <div class="section-header" style="margin-top:16px">
        <div class="section-title">${label}</div>
        <span class="count-badge">${primary.length + reserve.length}</span>
      </div>
      ${primary.map(mkCard).join('')}
      ${reserve.map(mkCard).join('')}`;
  };

  return `
    <div style="display:flex;justify-content:flex-end;margin-bottom:16px">
      <button class="btn btn-primary" data-action="add-staff">+ Добавить сотрудника</button>
    </div>
    ${section('engineer', '⚙️ Инженеры техподдержки')}
    ${section('coach',    '🎯 Коучи')}`;
}

// ── Comments tab ──────────────────────────────────────────────────────────
function renderCommentsTab() {
  const pending  = S.comments.filter(c => !c.resolved);
  const resolved = S.comments.filter(c => c.resolved);

  const card = (c, done) => {
    const staff = S.staff.find(m => m.id === c.staffId);
    const sess  = S.sessions.find(s => s.id === c.sessionId);
    const sd = sess ? `${sess.group} · ${formatDate(sess.date)} · ${sess.startTime}–${sess.endTime}` : 'Занятие удалено';
    return `
      <div class="admin-comment-card ${done?'resolved':''}">
        <div class="acm-session">📚 ${sd}</div>
        <div class="acm-staff">${staff ? `${roleEmoji(staff.role)} ${staff.name}` : '?'}</div>
        <div class="acm-text">${c.text}</div>
        ${c.adminReply ? `<div class="admin-reply" style="margin-bottom:8px">💬 Ваш ответ: ${c.adminReply}</div>` : ''}
        <div class="acm-footer">
          <span class="acm-time">${new Date(c.timestamp).toLocaleString('ru-RU')}</span>
          ${!done ? `
            <div style="display:flex;gap:6px;flex-direction:column;width:100%;margin-top:8px">
              <textarea class="reply-input" id="reply-${c.id}" placeholder="Ваш ответ (необязательно)...">${c.adminReply||''}</textarea>
              <div style="display:flex;gap:6px">
                <button class="btn btn-sm btn-success" data-action="resolve-comment" data-id="${c.id}">✅ Отметить решённым</button>
              </div>
            </div>` : ''}
        </div>
      </div>`;
  };

  return `
    <div class="section-header">
      <div class="section-title">Ожидают ответа</div>
      <span class="count-badge">${pending.length}</span>
    </div>
    ${pending.length ? pending.map(c=>card(c,false)).join('') :
      `<div class="empty" style="margin-bottom:20px"><div class="empty-icon">✅</div><p>Всё обработано</p></div>`}
    ${resolved.length ? `
      <div class="section-header" style="margin-top:20px">
        <div class="section-title">Решённые</div>
        <span class="count-badge">${resolved.length}</span>
      </div>
      ${resolved.map(c=>card(c,true)).join('')}` : ''}`;
}

// ── Report tab ────────────────────────────────────────────────────────────
function renderReportTab() {
  return `${renderMonthNav()}<div id="report-content">Загрузка...</div>`;
}

async function loadReport() {
  const data = await api.get(`/api/report?month=${S.month}`);

  const mkCard = (r) => {
    const isEng = r.staff.role === 'engineer';
    const color  = isEng ? 'var(--engineer)'      : 'var(--coach)';
    const light  = isEng ? 'var(--engineer-light)' : 'var(--coach-light)';
    const sessionLines = r.sessions.length
      ? r.sessions.map(s => `
          <div class="report-session-row">
            <span>${formatDate(s.date)}</span>
            <span style="color:var(--muted);font-size:.8rem">${s.startTime}–${s.endTime} · ${s.group}</span>
            <span style="margin-left:auto;font-weight:600;color:${color}">${fmtMoney(r.staff.ratePerSession)}</span>
          </div>`).join('')
      : `<div style="font-size:.85rem;color:var(--muted);padding:6px 0">Занятий в этом месяце нет</div>`;

    return `
      <div class="report-staff-card">
        <div class="report-card-header" style="background:${light}">
          <div style="display:flex;align-items:center;gap:10px">
            <span style="font-size:1.4rem">${roleEmoji(r.staff.role)}</span>
            <div>
              <div style="font-weight:700;font-size:1rem">${r.staff.name}</div>
              <div style="font-size:.78rem;color:${color}">${roleLabel(r.staff.role)}</div>
            </div>
          </div>
          <div style="text-align:right">
            <div style="font-size:1.4rem;font-weight:800;color:${color}">${fmtMoney(r.totalEarnings)}</div>
            <div style="font-size:.78rem;color:var(--muted)">${r.totalSessions} занятий × ${fmtMoney(r.staff.ratePerSession)}</div>
          </div>
        </div>
        <div class="report-card-sessions">${sessionLines}</div>
      </div>`;
  };

  const engineers = data.report.filter(r => r.staff.role === 'engineer');
  const coaches   = data.report.filter(r => r.staff.role === 'coach');

  const section = (label, items) => !items.length ? '' : `
    <div class="section-header" style="margin-top:16px">
      <div class="section-title">${label}</div>
    </div>
    ${items.map(mkCard).join('')}`;

  const el = document.getElementById('report-content');
  if (el) el.innerHTML = `
    ${section('⚙️ Инженеры техподдержки', engineers)}
    ${section('🎯 Коучи', coaches)}
    <div class="report-summary">
      <div><div class="rs-label">Месяц</div><div style="font-size:1rem;font-weight:600">${formatMonth(S.month)}</div></div>
      <div style="text-align:right"><div class="rs-label">Общий ФОТ</div><div class="rs-total">${fmtMoney(data.grandTotal)}</div></div>
    </div>`;
}

// ── Settings tab ──────────────────────────────────────────────────────────
function renderSettingsTab() {
  return `
    <div class="settings-card">
      <h3 style="margin-bottom:16px;font-size:1rem">Настройки системы</h3>
      <form id="settings-form">
        <div class="form-group">
          <label class="form-label">WhatsApp для уведомлений</label>
          <input class="form-input" type="text" name="whatsappNumber" value="${S.whatsapp}" placeholder="77054192399">
          <div style="font-size:.75rem;color:var(--muted);margin-top:4px">Номер без + и пробелов. Сотрудники будут отправлять комментарии на этот номер.</div>
        </div>
        <div class="form-group">
          <label class="form-label">Новый пароль администратора</label>
          <input class="form-input" type="password" name="adminPassword" placeholder="Оставьте пустым — не менять">
        </div>
        <div class="form-actions" style="justify-content:flex-start">
          <button type="submit" class="btn btn-primary">Сохранить настройки</button>
        </div>
      </form>
    </div>`;
}

// ── Month nav ─────────────────────────────────────────────────────────────
function renderMonthNav() {
  return `
    <div class="month-nav">
      <button class="month-btn" data-action="prev-month">‹</button>
      <div class="month-label">${formatMonth(S.month)}</div>
      <button class="month-btn" data-action="next-month">›</button>
    </div>`;
}

// ── Day modal ─────────────────────────────────────────────────────────────
function openDayModal(date) {
  const daySessions = S.sessions
    .filter(s => s.date === date)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  const cards = daySessions.map(s => {
    const engineers = S.staff.filter(m => s.staffIds.includes(m.id) && m.role === 'engineer');
    const coaches   = S.staff.filter(m => s.staffIds.includes(m.id) && m.role === 'coach');
    const place = [s.city, s.location].filter(Boolean).join(', ');
    return `
      <div class="day-session-card">
        <div class="day-s-info">
          <div class="day-s-time">${s.startTime}–${s.endTime} · <b>${s.group}</b>${s.topic && s.topic !== s.group ? ' · ' + s.topic : ''}</div>
          ${place ? `<div class="day-s-meta">📍 ${place}</div>` : ''}
          ${engineers.length ? `<div class="day-s-meta" style="color:var(--engineer)">⚙️ ${engineers.map(m=>m.name).join(', ')}</div>` : ''}
          ${coaches.length   ? `<div class="day-s-meta" style="color:var(--coach)">🎯 ${coaches.map(m=>m.name).join(', ')}</div>`   : ''}
        </div>
        <div style="display:flex;gap:4px;flex-shrink:0;align-items:flex-start">
          <button class="btn btn-sm btn-ghost" data-action="edit-session" data-id="${s.id}">✏️</button>
          <button class="btn btn-sm btn-danger" data-action="delete-session" data-id="${s.id}">🗑</button>
        </div>
      </div>`;
  }).join('');

  openModal(`
    <h2>📅 ${formatDate(date)}</h2>
    <div style="margin:12px 0">${cards}</div>
    <button class="btn btn-primary" style="width:100%;justify-content:center"
            data-action="add-session-for-date" data-date="${date}">+ Добавить занятие</button>
    <div class="form-actions" style="margin-top:8px">
      <button class="btn btn-ghost" data-action="close-modal">Закрыть</button>
    </div>`);
}

// ── Modals ────────────────────────────────────────────────────────────────
function openModal(html) {
  document.getElementById('modal').innerHTML = html;
  document.getElementById('modal').classList.remove('hidden');
  document.getElementById('modal-overlay').classList.remove('hidden');
  attachModalEvents();
}
function closeModal() {
  document.getElementById('modal').classList.add('hidden');
  document.getElementById('modal-overlay').classList.add('hidden');
}

function sessionForm(session, defaultDate = '') {
  const hasGroups = S.groups.length > 0;
  const staffBoxes = S.staff.map(m => `
    <label class="checkbox-item">
      <input type="checkbox" name="staffId" value="${m.id}" ${session && session.staffIds.includes(m.id) ? 'checked' : ''}>
      ${roleEmoji(m.role)} ${m.name}
    </label>`).join('');

  const groupOpts = S.groups.map(g =>
    `<option value="${g.name}" data-staff-ids="${(g.staffIds||[]).join(',')}" ${session && session.group===g.name?'selected':''}>${g.name}</option>`
  ).join('');

  const groupField = hasGroups ? `
    <div class="form-group">
      <label class="form-label">Группа</label>
      <select class="form-select" name="group" id="group-select" required>
        <option value="">— выберите группу —</option>
        ${groupOpts}
      </select>
      <div id="group-staff-hint" style="font-size:.75rem;color:var(--muted);margin-top:4px"></div>
    </div>` : `
    <div class="form-group">
      <label class="form-label">Группа</label>
      <input class="form-input" type="text" name="group" value="${session?session.group:''}" placeholder="Группа 1" required>
      <div style="font-size:.75rem;color:var(--warning);margin-top:4px">Сначала создайте группы во вкладке «Группы»</div>
    </div>`;

  return `
    <h2>${session ? '✏️ Редактировать занятие' : '+ Новое занятие'}</h2>
    <form id="session-form" data-id="${session?session.id:''}">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Дата</label>
          <input class="form-input" type="date" name="date" value="${session ? session.date : defaultDate}" required>
        </div>
        <div class="form-group">
          <label class="form-label">Начало / Конец</label>
          <div style="display:flex;gap:6px">
            <input class="form-input" type="time" name="startTime" value="${session?session.startTime:'10:00'}" required>
            <input class="form-input" type="time" name="endTime" value="${session?session.endTime:'12:00'}" required>
          </div>
        </div>
      </div>
      ${groupField}
      <div class="form-group">
        <label class="form-label">Тема занятия</label>
        <input class="form-input" type="text" name="topic" value="${session?session.topic||'':''}" placeholder="Введение в вайбкодинг">
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Город</label>
          <input class="form-input" type="text" name="city" value="${session?session.city||'':''}" placeholder="Алматы">
        </div>
        <div class="form-group">
          <label class="form-label">Адрес проведения</label>
          <input class="form-input" type="text" name="location" value="${session?session.location||'':''}" placeholder="ул. Абая 10, офис 5">
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Сотрудники</label>
        <div class="checkbox-grid" id="staff-checkboxes">${staffBoxes}</div>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button>
        <button type="submit" class="btn btn-primary">${session?'Сохранить':'Создать'}</button>
      </div>
    </form>`;
}

function staffForm(member) {
  return `
    <h2>${member ? '✏️ Редактировать сотрудника' : '+ Новый сотрудник'}</h2>
    <form id="staff-form" data-id="${member?member.id:''}">
      <div class="form-group">
        <label class="form-label">Имя и фамилия</label>
        <input class="form-input" type="text" name="name" value="${member?member.name:''}" placeholder="Алия Нурова" required>
      </div>
      <div class="form-group">
        <label class="form-label">Роль</label>
        <select class="form-select" name="role">
          <option value="engineer" ${member&&member.role==='engineer'?'selected':''}>⚙️ Инженер техподдержки</option>
          <option value="coach"    ${member&&member.role==='coach'?'selected':''}>🎯 Коуч</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Ставка за занятие (₸)</label>
        <input class="form-input" type="number" name="ratePerSession" value="${member?member.ratePerSession:5000}" min="0" required>
      </div>
      <div class="form-group">
        <label class="form-label">${member ? 'Новый пароль (пусто — не менять)' : 'Пароль'}</label>
        <input class="form-input" type="text" name="password" value="" placeholder="${member ? 'Оставьте пустым' : '1234'}">
      </div>
      <div class="form-group">
        <label class="form-label">Номер WhatsApp</label>
        <input class="form-input" type="tel" name="phone" value="${member ? member.phone||'' : ''}" placeholder="77001234567">
        <div style="font-size:.75rem;color:var(--muted);margin-top:4px">Без + и пробелов — для уведомлений о расписании</div>
      </div>
      <div class="form-group">
        <label class="checkbox-item" style="border:none;padding:0;gap:10px">
          <input type="checkbox" name="isReserve" value="1" ${member && member.isReserve ? 'checked' : ''}>
          <span>Запасной сотрудник <span style="font-size:.75rem;color:var(--muted)">(привлекается при форс-мажоре)</span></span>
        </label>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button>
        <button type="submit" class="btn btn-primary">${member?'Сохранить':'Добавить'}</button>
      </div>
    </form>`;
}

function groupForm(group) {
  const engineers = S.staff.filter(m => m.role === 'engineer');
  const coaches   = S.staff.filter(m => m.role === 'coach');
  const assigned  = group ? (group.staffIds||[]) : [];

  const mkBox = (m) => `
    <label class="checkbox-item ${m.isReserve ? 'reserve-item' : ''}">
      <input type="checkbox" name="staffId" value="${m.id}" ${assigned.includes(m.id)?'checked':''}>
      ${roleEmoji(m.role)} ${m.name}${m.isReserve ? ' <span class="reserve-badge">Запасной</span>' : ''}
    </label>`;

  const ePrimary = engineers.filter(m => !m.isReserve);
  const eReserve = engineers.filter(m =>  m.isReserve);
  const cPrimary = coaches.filter(m => !m.isReserve);
  const cReserve = coaches.filter(m =>  m.isReserve);

  const staffSection = (label, primary, reserve) => `
    <div class="form-group">
      <label class="form-label">${label}</label>
      ${primary.length ? `<div class="checkbox-grid">${primary.map(mkBox).join('')}</div>` : ''}
      ${reserve.length ? `
        <div style="font-size:.72rem;color:var(--muted);margin:6px 0 4px;text-transform:uppercase;letter-spacing:.04em">Запасные</div>
        <div class="checkbox-grid">${reserve.map(mkBox).join('')}</div>` : ''}
      ${!primary.length && !reserve.length ? '<p style="font-size:.85rem;color:var(--muted)">Нет сотрудников</p>' : ''}
    </div>`;

  return `
    <h2>${group ? '✏️ Редактировать группу' : '+ Новая группа'}</h2>
    <form id="group-form" data-id="${group?group.id:''}">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Название группы</label>
          <input class="form-input" type="text" name="name" value="${group?group.name:''}" placeholder="Группа А" required>
        </div>
        <div class="form-group">
          <label class="form-label">Учеников</label>
          <input class="form-input" type="number" name="size" value="${group?group.size:20}" min="1" max="50">
        </div>
      </div>
      ${staffSection('Инженеры техподдержки', ePrimary, eReserve)}
      ${staffSection('Коучи', cPrimary, cReserve)}
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button>
        <button type="submit" class="btn btn-primary">${group?'Сохранить':'Создать'}</button>
      </div>
    </form>`;
}

// ── WhatsApp ──────────────────────────────────────────────────────────────
function notifyStaffWhatsApp(session, staffIds) {
  const assigned = S.staff.filter(m => staffIds.includes(m.id) && m.phone);
  if (!assigned.length) return;
  const appUrl = window.location.origin;
  const makeMsg = (name) => [
    `📅 ${name}, у вас новое занятие!`,
    '',
    `🏫 Группа: ${session.group}`,
    `📆 Дата: ${formatDate(session.date)}`,
    `⏰ Время: ${session.startTime}–${session.endTime}`,
    session.topic && session.topic !== session.group ? `📚 Тема: ${session.topic}` : '',
    (session.city || session.location) ? `📍 ${[session.city, session.location].filter(Boolean).join(', ')}` : '',
    '',
    `👉 Расписание: ${appUrl}`,
  ].filter(Boolean).join('\n');

  const btns = assigned.map(m => `
    <a href="https://wa.me/${m.phone}?text=${encodeURIComponent(makeMsg(m.name))}"
       target="_blank" rel="noopener"
       class="btn btn-success" style="justify-content:center;text-decoration:none;display:flex">
      📱 Уведомить ${m.name}
    </a>`).join('');

  openModal(`
    <h2>📱 Уведомить сотрудников</h2>
    <p style="color:var(--muted);font-size:.88rem;margin-bottom:16px">
      Нажмите — откроется WhatsApp с готовым сообщением для каждого:
    </p>
    <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:16px">${btns}</div>
    <div class="form-actions">
      <button class="btn btn-ghost" data-action="close-modal">Закрыть</button>
    </div>`);
}

function sendWhatsApp(session, staffName, commentText) {
  if (!S.whatsapp) return;
  const msg = [
    '📅 Запрос на изменение расписания',
    '',
    `👤 Сотрудник: ${staffName}`,
    `🏫 Группа: ${session.group}`,
    `📆 Дата: ${formatDate(session.date)}`,
    `⏰ Время: ${session.startTime}–${session.endTime}`,
    `💬 Сообщение: ${commentText}`,
  ].join('\n');
  window.open(`https://wa.me/${S.whatsapp}?text=${encodeURIComponent(msg)}`, '_blank');
}

// ── Events ────────────────────────────────────────────────────────────────
function attachEvents() {
  document.getElementById('app').addEventListener('click', handleClick);
  document.getElementById('app').addEventListener('change', handleChange);
  document.getElementById('modal-overlay').onclick = closeModal;

  const settingsForm = document.getElementById('settings-form');
  if (settingsForm) settingsForm.addEventListener('submit', handleSettingsSubmit);

  if (S.view === 'admin' && S.tab === 'report') loadReport();
}

function attachModalEvents() {
  const m = document.getElementById('modal');
  m.addEventListener('click', handleClick);

  const alf = document.getElementById('admin-login-form');
  if (alf) alf.addEventListener('submit', handleAdminLoginSubmit);

  const sf = document.getElementById('session-form');
  if (sf) {
    sf.addEventListener('submit', handleSessionSubmit);
    const gs = document.getElementById('group-select');
    if (gs) gs.addEventListener('change', handleGroupSelect);
  }
  const stf = document.getElementById('staff-form');
  if (stf) stf.addEventListener('submit', handleStaffSubmit);

  const gf = document.getElementById('group-form');
  if (gf) gf.addEventListener('submit', handleGroupSubmit);
}

async function handleClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action, id, role, tab } = el.dataset;

  switch (action) {
    case 'admin-login':
      S.user = { role: 'admin', name: 'Руководитель' };
      S.view = 'admin';
      S.tab = 'schedule';
      saveSession(S.user);
      render();
      break;
    case 'logout':
      S.user = null;
      S.view = 'public';
      S.tab = 'calendar';
      clearSession();
      render();
      break;
    case 'tab':
      S.tab = tab;
      render();
      break;
    case 'prev-month': S.month = prevMonth(S.month); render(); break;
    case 'next-month': S.month = nextMonth(S.month); render(); break;

    case 'open-day':
      openDayModal(el.dataset.date);
      break;
    case 'add-session-for-date':
      openModal(sessionForm(null, el.dataset.date));
      break;
    case 'open-menu':
      openModal(`
        <h2>⚙️ Управление</h2>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:8px">
          <button class="btn btn-ghost" data-action="go-tab" data-tab="groups" style="justify-content:flex-start">🏫 Группы</button>
          <button class="btn btn-ghost" data-action="go-tab" data-tab="staff"  style="justify-content:flex-start">👥 Сотрудники</button>
          <button class="btn btn-ghost" data-action="go-tab" data-tab="report" style="justify-content:flex-start">💰 Отчёт</button>
          <button class="btn btn-ghost" data-action="go-tab" data-tab="comments" style="justify-content:flex-start">💬 Комментарии</button>
          <button class="btn btn-ghost" data-action="go-tab" data-tab="settings" style="justify-content:flex-start">🔧 Настройки</button>
        </div>
        <div class="form-actions" style="margin-top:8px">
          <button class="btn btn-ghost" data-action="close-modal">Закрыть</button>
        </div>`);
      break;
    case 'go-tab':
      S.tab = el.dataset.tab;
      closeModal();
      render();
      break;

    case 'add-session':    openModal(sessionForm(null)); break;
    case 'edit-session':   openModal(sessionForm(S.sessions.find(s=>s.id===id))); break;
    case 'delete-session':
      if (!confirm('Удалить занятие?')) break;
      await api.del(`/api/sessions/${id}`);
      await reload(); toast('Занятие удалено');
      break;

    case 'add-staff':  openModal(staffForm(null)); break;
    case 'edit-staff': openModal(staffForm(S.staff.find(m=>m.id===id))); break;
    case 'delete-staff':
      if (!confirm('Удалить сотрудника?')) break;
      await api.del(`/api/staff/${id}`);
      await reload(); toast('Сотрудник удалён');
      break;

    case 'add-group':  openModal(groupForm(null)); break;
    case 'edit-group': openModal(groupForm(S.groups.find(g=>g.id===id))); break;
    case 'delete-group':
      if (!confirm('Удалить группу?')) break;
      await api.del(`/api/groups/${id}`);
      await reload(); toast('Группа удалена');
      break;

    case 'close-modal': closeModal(); break;

    case 'toggle-comment':
      if (S.openComments.has(id)) S.openComments.delete(id);
      else S.openComments.add(id);
      render();
      break;

    case 'submit-comment': {
      const ta = document.getElementById(`ct-${id}`);
      const text = ta?.value.trim();
      if (!text) { toast('Введите текст комментария'); break; }
      await api.post('/api/comments', { sessionId: id, staffId: S.user.id, text });
      S.openComments.delete(id);
      const sess = S.sessions.find(s => s.id === id);
      if (sess) sendWhatsApp(sess, S.user.name, text);
      await reload();
      toast('Комментарий отправлен');
      break;
    }

    case 'resolve-comment': {
      const reply = document.getElementById(`reply-${id}`)?.value.trim() || null;
      await api.put(`/api/comments/${id}`, { resolved: true, adminReply: reply });
      await reload(); toast('Отмечено как решённое');
      break;
    }
  }
}

async function handleChange(e) {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  if (el.dataset.action === 'change-status') {
    await api.put(`/api/sessions/${el.dataset.id}`, { status: el.value });
    await reload();
  }
}

async function handleAdminLoginSubmit(e) {
  e.preventDefault();
  const password = e.target.querySelector('[name="password"]').value;
  const errEl = document.getElementById('admin-login-error');
  errEl.classList.add('hidden');
  const res = await api.post('/api/login', { role: 'admin', password });
  if (!res.ok) {
    errEl.textContent = res.error || 'Неверный пароль';
    errEl.classList.remove('hidden');
    return;
  }
  S.user = res.user;
  S.view = 'admin';
  S.tab = 'schedule';
  saveSession(res.user);
  closeModal();
  render();
}

function handleGroupSelect(e) {
  const opt = e.target.selectedOptions[0];
  const allIds    = opt?.dataset.staffIds?.split(',').filter(Boolean) || [];
  // auto-check only primary (non-reserve) staff; reserves stay unchecked
  const primaryIds = allIds.filter(id => {
    const m = S.staff.find(s => s.id === id);
    return m && !m.isReserve;
  });
  document.querySelectorAll('#staff-checkboxes input[name="staffId"]').forEach(cb => {
    cb.checked = primaryIds.includes(cb.value);
  });
  const hint = document.getElementById('group-staff-hint');
  if (hint) {
    const names = S.staff.filter(m => primaryIds.includes(m.id)).map(m => m.name).join(', ');
    hint.textContent = names ? `Автоматически выбраны: ${names}` : '';
  }
}

async function handleSessionSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  const staffIds = [...form.querySelectorAll('input[name="staffId"]:checked')].map(cb => cb.value);
  const payload = { ...data, staffIds, topic: data.topic || data.group };

  let savedSession;
  if (form.dataset.id) {
    savedSession = await api.put(`/api/sessions/${form.dataset.id}`, payload);
    toast('Занятие обновлено');
  } else {
    savedSession = await api.post('/api/sessions', payload);
    toast('Занятие создано');
  }
  closeModal();
  await reload();
  const today = new Date().toISOString().slice(0, 10);
  if (savedSession.date >= today) {
    notifyStaffWhatsApp(savedSession, staffIds);
  }
}

async function handleStaffSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  data.ratePerSession = Number(data.ratePerSession);
  data.isReserve = data.isReserve === '1';
  if (!data.password) delete data.password;

  if (form.dataset.id) {
    await api.put(`/api/staff/${form.dataset.id}`, data);
    toast('Данные сохранены');
  } else {
    if (!data.password) data.password = '1234';
    await api.post('/api/staff', data);
    toast('Сотрудник добавлен');
  }
  closeModal(); await reload();
}

async function handleGroupSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  const staffIds = [...form.querySelectorAll('input[name="staffId"]:checked')].map(cb => cb.value);
  const payload = { name: data.name, size: Number(data.size)||20, staffIds };

  if (form.dataset.id) {
    await api.put(`/api/groups/${form.dataset.id}`, payload);
    toast('Группа обновлена');
  } else {
    await api.post('/api/groups', payload);
    toast('Группа создана');
  }
  closeModal(); await reload();
}

async function handleSettingsSubmit(e) {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  const payload = { whatsappNumber: data.whatsappNumber };
  if (data.adminPassword) payload.adminPassword = data.adminPassword;
  await api.put('/api/config', payload);
  S.whatsapp = data.whatsappNumber;
  toast('Настройки сохранены');
}

// ── Init ──────────────────────────────────────────────────────────────────
loadAll().then(render);
