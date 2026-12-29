const rupiah = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const statusLabel = { waiting: 'MENUNGGU', called: 'DIPANGGIL', done: 'SELESAI', cancelled: 'DIBATALKAN' };
let menu = [];
let info = { orderUrl: location.origin };
let queueState = { tickets: [], waiting: [], nowServing: null };

async function api(path, options = {}) {
  const { headers, ...rest } = options;
  const res = await fetch(path, { ...rest, headers: { 'Content-Type': 'application/json', ...(headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Terjadi kesalahan.');
  return data;
}

function selectedMenu() {
  const id = document.querySelector('input[name="menu"]:checked')?.value;
  return menu.find((item) => item.id === id);
}

function updateTotal() {
  const item = selectedMenu();
  const qty = Math.max(1, Number(document.getElementById('qty').value || 1));
  document.getElementById('total').textContent = rupiah(item ? item.price * qty : 0);
}

function renderMenu() {
  const groups = [...new Set(menu.map((item) => item.series))];
  document.getElementById('menuList').innerHTML = groups.map((series) => {
    const items = menu.filter((item) => item.series === series);
    const prices = [...new Set(items.map((item) => item.price))];
    const priceText = prices.length === 1 ? rupiah(prices[0]) : prices.map(rupiah).join(' / ');
    return `<div class="series"><h3>${esc(series)}</h3><span>${priceText}</span></div>
      <div class="menuGrid">${items.map((item) => `
        <label class="menuItem">
          <input type="radio" name="menu" value="${item.id}">
          <strong>${esc(item.name)}</strong><span>${rupiah(item.price)}</span>
        </label>`).join('')}</div>`;
  }).join('');
  document.querySelectorAll('input[name="menu"]').forEach((el) => el.addEventListener('change', updateTotal));
  updateTotal();
}


let noticeAudioContext = null;

function updateNotificationButton() {
  const button = document.getElementById('enableNotification');
  const hint = document.getElementById('notificationHint');
  if (!button || !hint) return;
  if (!('Notification' in window)) {
    button.textContent = 'Pemberitahuan Browser Tidak Didukung';
    button.disabled = true;
    hint.textContent = 'Browser ini tidak mendukung pemberitahuan. Pemberitahuan besar tetap muncul di halaman tiket ini, jadi halaman jangan ditutup selama menunggu.';
    return;
  }
  if (Notification.permission === 'granted') {
    button.textContent = 'Pemberitahuan Aktif';
    hint.textContent = 'Pemberitahuan aktif. HP akan berbunyi dan bergetar saat pesanan dipanggil atau selesai, selama halaman tiket ini tidak ditutup.';
  } else if (Notification.permission === 'denied') {
    button.textContent = 'Pemberitahuan Diblokir Browser';
    hint.textContent = 'Izin pemberitahuan diblokir. Pemberitahuan besar tetap muncul di halaman tiket ini, jadi halaman jangan ditutup selama menunggu.';
  } else {
    button.textContent = 'Aktifkan Pemberitahuan';
    hint.textContent = 'Aktifkan pemberitahuan supaya HP berbunyi dan bergetar saat pesanan dipanggil atau selesai. Halaman tiket ini jangan ditutup selama menunggu.';
  }
}

function playNoticeSound() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!noticeAudioContext) noticeAudioContext = new AudioContext();
    if (noticeAudioContext.state === 'suspended') noticeAudioContext.resume();
    [0, 0.35].forEach((delay) => {
      const oscillator = noticeAudioContext.createOscillator();
      const gain = noticeAudioContext.createGain();
      oscillator.frequency.value = 880;
      gain.gain.value = 0.12;
      oscillator.connect(gain).connect(noticeAudioContext.destination);
      oscillator.start(noticeAudioContext.currentTime + delay);
      oscillator.stop(noticeAudioContext.currentTime + delay + 0.22);
    });
  } catch (_) {}
}

function handleTicketNotice(ticket) {
  const notice = document.getElementById('orderNotice');
  updateNotificationButton();
  if (!notice) return;

  if (ticket.status !== 'called' && ticket.status !== 'done') {
    notice.classList.add('hidden');
    notice.textContent = '';
    return;
  }

  const isDone = ticket.status === 'done';
  const title = isDone ? 'Pesanan kamu sudah selesai!' : 'Nomor kamu dipanggil!';
  const message = isDone
    ? `${ticket.menuName} × ${ticket.qty} untuk ${ticket.name} sudah siap. Silakan ambil di kasir dan tunjukkan tiket ${ticket.code}.`
    : `Tiket ${ticket.code} sedang dilayani. Silakan menuju kasir.`;
  notice.textContent = `${title} ${message}`;
  notice.classList.toggle('called', !isDone);
  notice.classList.remove('hidden');

  const notifiedKey = `tehIdamanNotified:${ticket.code}:${ticket.status}`;
  if (localStorage.getItem(notifiedKey)) return;
  localStorage.setItem(notifiedKey, '1');
  if (navigator.vibrate) navigator.vibrate([250, 120, 250, 120, 400]);
  playNoticeSound();
  if ('Notification' in window && Notification.permission === 'granted') {
    const notification = new Notification(title, { body: message, tag: notifiedKey });
    notification.onclick = () => { window.focus(); showTab('ticket'); notification.close(); };
  }
}

function myTicket() {
  const params = new URLSearchParams(location.search);
  const code = params.get('ticket') || localStorage.getItem('tehIdamanTicketCode');
  return queueState.tickets.find((ticket) => ticket.code === code) || null;
}

function renderTicket() {
  const ticket = myTicket();
  document.getElementById('ticketEmpty').classList.toggle('hidden', Boolean(ticket));
  document.getElementById('ticketCard').classList.toggle('hidden', !ticket);
  if (!ticket) return;
  const ticketUrl = `${info.orderUrl}/?ticket=${encodeURIComponent(ticket.code)}`;
  document.getElementById('ticketCode').textContent = ticket.code;
  document.getElementById('ticketStatus').textContent = statusLabel[ticket.status] || ticket.status;
  handleTicketNotice(ticket);
  document.getElementById('ticketQr').src = '/api/qr?text=' + encodeURIComponent(ticketUrl);
  const ahead = queueState.waiting.findIndex((item) => item.code === ticket.code);
  document.getElementById('ticketDetail').innerHTML = `
    <dt>Nama</dt><dd>${esc(ticket.name)}</dd>
    <dt>Menu</dt><dd>${esc(ticket.menuName)} × ${ticket.qty}</dd>
    <dt>Gula / es</dt><dd>${esc(ticket.sugar)} / ${esc(ticket.ice)}</dd>
    <dt>Total bayar</dt><dd>${rupiah(ticket.total)}</dd>
    <dt>Perkiraan tunggu</dt><dd>${ticket.status === 'waiting' && ahead >= 0 ? '± ' + ((ahead + 1) * 3) + ' menit' : '—'}</dd>`;
  const own = localStorage.getItem('tehIdamanTicketCode') === ticket.code && localStorage.getItem('tehIdamanTicketToken');
  document.getElementById('cancelTicket').classList.toggle('hidden', !own || ticket.status === 'done' || ticket.status === 'cancelled');
}

function ticketRow(ticket, admin = false) {
  return `<div class="row">
    <div><strong>${esc(ticket.code)}</strong> · ${esc(ticket.name)}<br>
    <small>${esc(ticket.menuName)} × ${ticket.qty} · ${rupiah(ticket.total)} · gula ${esc(ticket.sugar)}, es ${esc(ticket.ice)}</small></div>
    <div><span class="badge">${statusLabel[ticket.status] || esc(ticket.status)}</span>
    ${admin && ticket.status !== 'done' && ticket.status !== 'cancelled' ? `<button class="button" data-admin-cancel="${esc(ticket.code)}">Batalkan</button>` : ''}</div>
  </div>`;
}

function renderState() {
  const serving = queueState.nowServing;
  document.getElementById('nowServing').textContent = serving ? serving.code : '—';
  document.getElementById('nowServingMenu').textContent = serving ? `${serving.name} · ${serving.menuName}` : 'Belum ada panggilan';
  const active = queueState.tickets.filter((ticket) => ticket.status === 'waiting' || ticket.status === 'called');
  document.getElementById('boardList').innerHTML = active.length
    ? active.map((ticket) => ticketRow(ticket)).join('')
    : '<p class="empty">Antrean kosong. Silakan ambil nomor pertama.</p>';
  document.getElementById('adminList').innerHTML = queueState.tickets.length
    ? [...queueState.tickets].reverse().map((ticket) => ticketRow(ticket, true)).join('')
    : '<p class="empty">Belum ada tiket hari ini.</p>';
  document.querySelectorAll('[data-admin-cancel]').forEach((button) => {
    button.addEventListener('click', () => adminAction('/api/admin/cancel', { code: button.dataset.adminCancel }));
  });
  renderTicket();
}

async function refresh() {
  try {
    queueState = await api('/api/state');
    renderState();
  } catch (_) {}
}

function showTab(name) {
  document.querySelectorAll('.tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((panel) => panel.classList.toggle('active', panel.id === 'tab-' + name));
}

document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => showTab(tab.dataset.tab)));
document.getElementById('qty').addEventListener('input', updateTotal);

document.getElementById('orderForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = document.getElementById('orderError');
  error.textContent = '';
  try {
    const item = selectedMenu();
    if (!item) throw new Error('Pilih menu dulu.');
    const result = await api('/api/tickets', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('customerName').value,
        menuId: item.id,
        qty: Number(document.getElementById('qty').value),
        sugar: document.getElementById('sugar').value,
        ice: document.getElementById('ice').value,
      }),
    });
    localStorage.setItem('tehIdamanTicketCode', result.ticket.code);
    localStorage.setItem('tehIdamanTicketToken', result.token);
    localStorage.removeItem(`tehIdamanNotified:${result.ticket.code}:called`);
    localStorage.removeItem(`tehIdamanNotified:${result.ticket.code}:done`);
    history.replaceState(null, '', '/?ticket=' + encodeURIComponent(result.ticket.code));
    queueState = result.state;
    renderState();
    showTab('ticket');
  } catch (err) {
    error.textContent = err.message;
  }
});


document.getElementById('enableNotification').addEventListener('click', async () => {
  playNoticeSound();
  if ('Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission();
  }
  updateNotificationButton();
});

document.getElementById('cancelTicket').addEventListener('click', async () => {
  const ticket = myTicket();
  if (!ticket || !confirm('Batalkan antrean ' + ticket.code + '?')) return;
  try {
    const result = await api(`/api/tickets/${encodeURIComponent(ticket.code)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ token: localStorage.getItem('tehIdamanTicketToken') }),
    });
    queueState = result.state;
    renderState();
  } catch (err) { alert(err.message); }
});

async function adminAction(path, body = {}) {
  const pin = document.getElementById('adminPin').value;
  sessionStorage.setItem('tehIdamanAdminPin', pin);
  const message = document.getElementById('adminMessage');
  try {
    const result = await api(path, { method: 'POST', headers: { 'x-admin-pin': pin }, body: JSON.stringify(body) });
    if (result.state) queueState = result.state;
    message.textContent = result.called ? 'Memanggil ' + result.called.code + ' — ' + result.called.name : 'Berhasil.';
    renderState();
    return result;
  } catch (err) {
    message.textContent = err.message;
    throw err;
  }
}

document.getElementById('callNext').addEventListener('click', () => adminAction('/api/admin/next').catch(() => {}));
document.getElementById('completeCurrent').addEventListener('click', () => adminAction('/api/admin/complete').catch(() => {}));
document.getElementById('resetQueue').addEventListener('click', () => {
  if (confirm('Kosongkan semua antrean dan mulai lagi dari A-001?')) adminAction('/api/admin/reset').catch(() => {});
});
document.getElementById('verifyTicket').addEventListener('click', async () => {
  const code = document.getElementById('verifyCode').value.trim().toUpperCase();
  try {
    const result = await adminAction('/api/admin/verify', { code });
    document.getElementById('adminMessage').textContent = result.valid
      ? `Tiket ${result.ticket.code} valid — ${result.ticket.name}, ${result.ticket.menuName} × ${result.ticket.qty}, ${statusLabel[result.ticket.status]}.`
      : `Tiket ${result.ticket.code} tidak berlaku (${statusLabel[result.ticket.status]}).`;
  } catch (_) {}
});

document.getElementById('fullscreenQr').addEventListener('click', () => {
  document.getElementById('qrPoster').requestFullscreen?.();
});

(async function init() {
  const [menuResult, infoResult] = await Promise.all([api('/api/menu'), api('/api/info')]);
  menu = menuResult.menu;
  info = infoResult;
  renderMenu();
  const qrSrc = '/api/qr?text=' + encodeURIComponent(info.orderUrl + '/');
  document.getElementById('entryQr').src = qrSrc;
  document.getElementById('downloadQr').href = qrSrc;
  document.getElementById('entryUrl').textContent = info.orderUrl;
  document.getElementById('adminPin').value = sessionStorage.getItem('tehIdamanAdminPin') || '';
  await refresh();
  if (new URLSearchParams(location.search).get('ticket')) showTab('ticket');
  setInterval(refresh, 3000);
})();
