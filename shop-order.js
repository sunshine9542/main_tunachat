const PRODUCTS = {
  writing: { name: '힐링라이팅', needsAddress: true },
  drawing: { name: '힐링드로잉', needsAddress: true },
  recording: { name: '힐링레코딩', needsAddress: false },
};

const ADMIN_TOKEN_KEY = 'tunachat_shop_admin_token';

function shopApi(path) {
  const routes = {
    '/api/shop-orders': 'orders',
    '/api/shop-orders/view': 'view',
    '/api/shop-orders/delete': 'delete',
    '/api/shop-admin/login': 'admin-login',
    '/api/shop-admin/orders': 'admin-orders',
    '/api/shop-admin/delete': 'admin-delete',
    '/api/shop-admin/logout': 'admin-logout',
    '/api/shop-admin/cash-issued': 'admin-cash-issued',
    '/api/shop-admin/payment': 'admin-payment',
  };
  const base = location.pathname.replace(/[^/]*$/, '');
  return base + 'shop-api.php?route=' + encodeURIComponent(routes[path] || '');
}
let adminView = 0;
let cashReceiptNumberEdited = false;
let cashReceiptPhoneSeen = '';

function digitsOnly(value) {
  return String(value || '').replace(/\D/g, '');
}

function cashReceiptPurpose() {
  const checked = document.querySelector('input[name="cash-receipt-purpose"]:checked');
  return checked ? checked.value : 'income';
}

function fillCashReceiptNumberFromPhone() {
  const phone = document.getElementById('order-phone');
  const number = document.getElementById('order-cash-receipt-number');
  if (!phone || !number || cashReceiptNumberEdited) return;
  number.value = phone.value.trim();
  cashReceiptPhoneSeen = phone.value.trim();
}

function syncCashReceiptFields() {
  const box = document.getElementById('order-cash-receipt');
  const fields = document.getElementById('order-cash-receipt-fields');
  const incomeFields = document.getElementById('cash-receipt-income-fields');
  const expenseFields = document.getElementById('cash-receipt-expense-fields');
  const number = document.getElementById('order-cash-receipt-number');
  const business = document.getElementById('order-cash-receipt-business');
  if (!box || !fields || !incomeFields || !expenseFields || !number || !business) return;
  const requested = box.checked;
  const purpose = cashReceiptPurpose();
  fields.hidden = !requested;
  incomeFields.hidden = !requested || purpose !== 'income';
  expenseFields.hidden = !requested || purpose !== 'expense';
  number.required = requested && purpose === 'income';
  business.required = requested && purpose === 'expense';
  document.querySelectorAll('input[name="cash-receipt-purpose"]').forEach((input) => {
    input.required = requested;
  });
  if (requested && purpose === 'income') fillCashReceiptNumberFromPhone();
}

function productFromQuery() {
  const value = new URLSearchParams(location.search).get('product');
  return PRODUCTS[value] ? value : 'writing';
}

function syncOrderFields() {
  const product = document.getElementById('order-product');
  const addressWrap = document.getElementById('order-address-wrap');
  const emailWrap = document.getElementById('order-email-wrap');
  const emailNote = document.getElementById('order-email-note');
  const emailLabel = document.getElementById('order-email-label');
  const addressRequired = document.getElementById('order-address-required');
  if (!product || !addressWrap || !emailWrap) return;
  const needsAddress = PRODUCTS[product.value] ? PRODUCTS[product.value].needsAddress : false;
  addressWrap.hidden = !needsAddress;
  emailWrap.hidden = false;
  document.getElementById('order-address').required = needsAddress;
  if (addressRequired) addressRequired.hidden = !needsAddress;
  document.getElementById('order-email').required = true;
  if (emailLabel) {
    emailLabel.textContent = needsAddress ? '안내를 받을 이메일' : '안내와 쿠폰을 받을 이메일';
  }
  if (emailNote) {
    emailNote.textContent = needsAddress
      ? '주문 안내를 받을 이메일 주소를 적어 주세요.'
      : '주문 안내와 쿠폰을 받을 이메일 주소를 적어 주세요.';
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch (e) {
    return {};
  }
}

async function submitSecretOrder(event) {
  event.preventDefault();
  const product = document.getElementById('order-product').value;
  const name = document.getElementById('order-name').value.trim();
  const phone = document.getElementById('order-phone').value.trim();
  const address = document.getElementById('order-address').value.trim();
  const email = document.getElementById('order-email').value.trim();
  const depositor = document.getElementById('order-depositor').value.trim();
  const password = document.getElementById('order-password').value;
  const password2 = document.getElementById('order-password2').value;
  const consent = document.getElementById('order-consent').checked;
  const cashReceipt = document.getElementById('order-cash-receipt').checked;
  const cashReceiptPurposeValue = cashReceiptPurpose();
  const cashReceiptNumber = document.getElementById('order-cash-receipt-number').value.trim();
  const cashReceiptBusiness = document.getElementById('order-cash-receipt-business').value.trim();
  const error = document.getElementById('order-error');
  error.textContent = '';

  if (!PRODUCTS[product] || !name || !phone || !depositor || password.length < 8) {
    error.textContent = '이름, 연락처, 입금자명, 비밀번호를 확인해 주세요. 비밀번호는 8자 이상입니다.';
    return;
  }
  if (PRODUCTS[product].needsAddress && !address) {
    error.textContent = '받을 주소를 적어 주세요.';
    return;
  }
  if (!email) {
    error.textContent = PRODUCTS[product].needsAddress
      ? '안내를 받을 이메일을 적어 주세요.'
      : '안내와 쿠폰을 받을 이메일을 적어 주세요.';
    return;
  }
  if (password !== password2) {
    error.textContent = '비밀번호가 서로 다릅니다.';
    return;
  }
  if (cashReceipt) {
    if (cashReceiptPurposeValue !== 'income' && cashReceiptPurposeValue !== 'expense') {
      error.textContent = '현금영수증 용도를 선택해 주세요.';
      return;
    }
    if (cashReceiptPurposeValue === 'income') {
      const issueNumber = cashReceiptNumber || phone;
      if (!issueNumber || digitsOnly(issueNumber).length < 8) {
        error.textContent = '현금영수증 발급 번호를 확인해 주세요. 전화번호 또는 현금영수증 카드번호를 적어 주세요.';
        return;
      }
    }
    if (cashReceiptPurposeValue === 'expense' && digitsOnly(cashReceiptBusiness).length !== 10) {
      error.textContent = '사업자등록번호 10자리를 적어 주세요.';
      return;
    }
  }
  if (!consent) {
    error.textContent = '개인정보 수집·이용에 동의해야 주문을 남길 수 있습니다.';
    return;
  }

  const payload = { product, name, phone, address, email, depositor, password, consent: true, cashReceipt };
  if (cashReceipt) {
    payload.cashReceiptPurpose = cashReceiptPurposeValue;
    if (cashReceiptPurposeValue === 'income') payload.cashReceiptNumber = cashReceiptNumber || phone;
    if (cashReceiptPurposeValue === 'expense') payload.cashReceiptBusinessNumber = cashReceiptBusiness;
  }

  try {
    const response = await fetch(shopApi('/api/shop-orders'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await readJson(response);
    if (!response.ok || !data.id) {
      error.textContent = data.error || '주문을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.';
      return;
    }
    sessionStorage.setItem('tunachat_shop_order_done', data.id);
    sessionStorage.setItem('tunachat_shop_notice_status', data.noticeStatus || 'pending');
    location.href = 'shop-board.html?done=' + encodeURIComponent(data.id);
  } catch (e) {
    error.textContent = '주문을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  }
}

function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(kst.getUTCDate()).padStart(2, '0');
  return y + '.' + m + '.' + day;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

async function renderBoard() {
  const list = document.getElementById('order-board-list');
  if (!list) return;
  let orders = [];
  try {
    const response = await fetch(shopApi('/api/shop-orders'));
    const data = await readJson(response);
    orders = Array.isArray(data) ? data : [];
  } catch (e) {
    list.innerHTML = '<p class="order-empty">주문현황을 불러오지 못했습니다.</p>';
    return;
  }
  const doneId = new URLSearchParams(location.search).get('done') || sessionStorage.getItem('tunachat_shop_order_done');
  const done = document.getElementById('order-done');
  if (done && doneId && orders.some((order) => order.id === doneId)) {
    done.hidden = false;
    const notice = document.getElementById('order-notice-status');
    const status = sessionStorage.getItem('tunachat_shop_notice_status') || 'pending';
    if (notice) {
      if (status === 'sent') notice.textContent = '주문 안내를 이메일로 보냈습니다.';
      else if (status === 'not_sent') notice.textContent = '주문은 저장되었지만 안내 메일은 보내지 못했습니다. 계좌 안내는 메일로 보내 드립니다. 메일이 오지 않으면 soricollage@naver.com으로 알려 주세요.';
      else notice.textContent = '주문 안내 메일은 아직 보내지 않았습니다. 계좌는 안내 메일로 보내 드립니다.';
    }
  }
  if (!orders.length) {
    list.innerHTML = '<p class="order-empty">아직 남긴 주문이 없습니다.</p>';
    return;
  }
  list.innerHTML = orders.map((order) => (
    '<button type="button" class="order-row" data-id="' + escapeHtml(order.id) + '">' +
      '<span class="order-lock">주문</span>' +
      '<span class="order-row-title">' + escapeHtml(order.productName) + ' 주문</span>' +
      '<span class="order-row-date">' + formatDate(order.createdAt) + '</span>' +
    '</button>'
  )).join('');
  list.querySelectorAll('.order-row').forEach((button) => {
    button.addEventListener('click', () => openSecretOrder(button.dataset.id));
  });
}

function customerNoticeText(text) {
  return String(text).split(/\r\n|\n|\r/).filter((line) => !/^(은행|계좌번호|예금주):/.test(line.trim())).join('\n');
}

function noticeStatusLabel(status) {
  if (status === 'sent') return '안내 메일을 보냈습니다';
  if (status === 'not_sent') return '안내 메일을 보내지 못했습니다';
  if (status === 'pending') return '안내 메일 대기';
  return '';
}

function cashReceiptDetailRows(order, escaped) {
  if (!order.cashReceiptRequested) {
    return '<div><dt>현금영수증</dt><dd data-cash="status">' + (escaped ? '요청 없음' : '') + '</dd></div>';
  }
  const numberLabel = order.cashReceiptPurpose === '지출증빙용' ? '사업자등록번호' : '발급 번호';
  if (escaped) {
    return '<div><dt>현금영수증</dt><dd>요청함</dd></div>' +
      '<div><dt>용도</dt><dd>' + escapeHtml(order.cashReceiptPurpose || '') + '</dd></div>' +
      '<div><dt>' + numberLabel + '</dt><dd>' + escapeHtml(order.cashReceiptNumber || '') + '</dd></div>';
  }
  return '<div><dt>현금영수증</dt><dd data-cash="status"></dd></div>' +
    '<div><dt>용도</dt><dd data-cash="purpose"></dd></div>' +
    '<div><dt>' + numberLabel + '</dt><dd data-cash="number"></dd></div>';
}

function detailHtml(order) {
  return '<h2>주문내용</h2>' +
    '<dl class="order-secret-meta">' +
      '<div><dt>상품</dt><dd></dd></div>' +
      '<div><dt>이름</dt><dd></dd></div>' +
      '<div><dt>연락처</dt><dd></dd></div>' +
      (order.address ? '<div><dt>주소</dt><dd></dd></div>' : '') +
      '<div><dt>이메일</dt><dd></dd></div>' +
      '<div><dt>입금자명</dt><dd></dd></div>' +
      cashReceiptDetailRows(order, false) +
      (order.noticeStatus ? '<div><dt>안내</dt><dd></dd></div>' : '') +
    '</dl>' +
    (order.noticeText ? '<p class="order-notice-text"></p>' : '') +
    '<div class="order-transfer">' +
      '<h3>송금 안내</h3>' +
      '<p>안내 메일에 적힌 계좌로 송금해 주세요. 입금자명은 주문에 적은 이름으로 보내 주세요.</p>' +
    '</div>' +
    '<div class="shop-contact">' +
      '<p>주문 안내는 admin@playio.net에서 자동으로 보냅니다.</p>' +
      '<p>해당 메일은 발신 전용입니다. 문의는 주문현황에 남기거나 <a href="mailto:soricollage@naver.com">soricollage@naver.com</a>으로 보내 주세요.</p>' +
    '</div>' +
    '<button class="detail-cta detail-cta-ghost" id="order-delete" type="button">이 주문 삭제</button>';
}

function fillDetail(panel, order) {
  const values = panel.querySelectorAll('.order-secret-meta dd:not([data-cash])');
  let index = 0;
  values[index++].textContent = order.productName || '';
  values[index++].textContent = order.name || '';
  values[index++].textContent = order.phone || '';
  if (order.address) values[index++].textContent = order.address;
  values[index++].textContent = order.email || '';
  values[index++].textContent = order.depositor || '';
  const cashStatus = panel.querySelector('[data-cash="status"]');
  if (cashStatus) cashStatus.textContent = order.cashReceiptRequested ? '요청함' : '요청 없음';
  const cashPurpose = panel.querySelector('[data-cash="purpose"]');
  if (cashPurpose) cashPurpose.textContent = order.cashReceiptPurpose || '';
  const cashNumber = panel.querySelector('[data-cash="number"]');
  if (cashNumber) cashNumber.textContent = order.cashReceiptNumber || '';
  if (order.noticeStatus) values[index++].textContent = noticeStatusLabel(order.noticeStatus);
  const notice = panel.querySelector('.order-notice-text');
  if (notice) notice.textContent = customerNoticeText(order.noticeText || '');
}

async function openSecretOrder(id) {
  const panel = document.getElementById('order-secret-panel');
  if (!panel) return;
  const password = prompt('주문 비밀번호를 입력해 주세요.');
  if (password == null) return;
  const response = await fetch(shopApi('/api/shop-orders/view'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, password }),
  });
  const data = await readJson(response);
  if (!response.ok) {
    alert(data.error || '주문내용을 열 수 없습니다.');
    return;
  }
  panel.hidden = false;
  panel.innerHTML = detailHtml(data);
  fillDetail(panel, data);
  const remove = document.getElementById('order-delete');
  if (remove) {
    remove.addEventListener('click', () => deleteOwnOrder(id, password, panel));
  }
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function deleteOwnOrder(id, password, panel) {
  if (!confirm('이 주문과 개인정보를 삭제할까요?')) return;
  const response = await fetch(shopApi('/api/shop-orders/delete'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, password }),
  });
  const data = await readJson(response);
  if (!response.ok) {
    alert(data.error || '주문을 삭제하지 못했습니다.');
    return;
  }
  panel.hidden = true;
  panel.innerHTML = '';
  if (sessionStorage.getItem('tunachat_shop_order_done') === id) {
    sessionStorage.removeItem('tunachat_shop_order_done');
    sessionStorage.removeItem('tunachat_shop_notice_status');
  }
  renderBoard();
}

function adminHeaders() {
  return {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + (sessionStorage.getItem(ADMIN_TOKEN_KEY) || ''),
  };
}

let adminOrdersCache = [];

function cashReceiptRequests(data) {
  return data.filter((order) => order.cashReceiptRequested);
}

function csvCell(value) {
  const text = String(value == null ? '' : value);
  return '"' + text.replace(/"/g, '""') + '"';
}

function cashReceiptStatus(order) {
  if (order.cashReceiptIssued) return '발급 완료';
  if (!order.paymentConfirmed) return '입금 확인 전';
  return '발급 전';
}

function downloadCashReceiptFile(rows, filename) {
  const lines = [
    ['주문일', '상품', '이름', '입금자명', '연락처', '이메일', '용도', '발급 번호', '입금 상태', '발급 상태'].map(csvCell).join(','),
  ];
  rows.forEach((order) => {
    lines.push([
      formatDate(order.createdAt),
      order.productName || '',
      order.name || '',
      order.depositor || '',
      order.phone || '',
      order.email || '',
      order.cashReceiptPurpose || '',
      order.cashReceiptNumber || '',
      order.paymentConfirmed ? '입금 확인' : '입금 확인 전',
      cashReceiptStatus(order),
    ].map(csvCell).join(','));
  });
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function downloadCashReceipts() {
  downloadCashReceiptFile(cashReceiptRequests(adminOrdersCache), '현금영수증-요청.csv');
}

function downloadCashReceiptsToIssue() {
  const rows = cashReceiptRequests(adminOrdersCache).filter((order) => order.paymentConfirmed && !order.cashReceiptIssued);
  downloadCashReceiptFile(rows, '현금영수증-발급할-목록.csv');
}

function renderCashReceipts(data) {
  const box = document.getElementById('admin-cash-receipts');
  const list = document.getElementById('admin-cash-list');
  if (!box || !list) return;
  box.hidden = false;
  const rows = cashReceiptRequests(data);
  if (!rows.length) {
    list.innerHTML = '<p class="order-empty">현금영수증을 요청한 주문이 없습니다.</p>';
    return;
  }
  list.innerHTML = '<div class="admin-cash-table-wrap"><table class="admin-cash-table"><thead><tr>' +
    '<th>주문일</th><th>상품</th><th>이름</th><th>입금자명</th><th>연락처</th><th>이메일</th><th>용도</th><th>발급 번호</th><th>입금</th><th>상태</th><th>표시</th>' +
    '</tr></thead><tbody>' +
    rows.map((order) => (
      '<tr>' +
        '<td>' + escapeHtml(formatDate(order.createdAt)) + '</td>' +
        '<td>' + escapeHtml(order.productName || '') + '</td>' +
        '<td>' + escapeHtml(order.name || '') + '</td>' +
        '<td>' + escapeHtml(order.depositor || '') + '</td>' +
        '<td>' + escapeHtml(order.phone || '') + '</td>' +
        '<td>' + escapeHtml(order.email || '') + '</td>' +
        '<td>' + escapeHtml(order.cashReceiptPurpose || '') + '</td>' +
        '<td>' + escapeHtml(order.cashReceiptNumber || '') + '</td>' +
        '<td>' + (order.paymentConfirmed ? '입금 확인' : '입금 확인 전') + '</td>' +
        '<td class="admin-cash-status">' + escapeHtml(cashReceiptStatus(order)) + '</td>' +
        '<td>' +
          '<button class="detail-cta detail-cta-ghost" type="button" data-payment="' + escapeHtml(order.id) + '" data-confirmed="' + (order.paymentConfirmed ? '1' : '0') + '">' +
            (order.paymentConfirmed ? '입금 확인 되돌리기' : '입금 확인') +
          '</button>' +
          (order.paymentConfirmed || order.cashReceiptIssued
            ? ' <button class="detail-cta detail-cta-ghost" type="button" data-cash-issued="' + escapeHtml(order.id) + '" data-issued="' + (order.cashReceiptIssued ? '1' : '0') + '">' +
              (order.cashReceiptIssued ? '발급 전으로 되돌리기' : '발급 완료로 표시') +
              '</button>'
            : '') +
        '</td>' +
      '</tr>'
    )).join('') +
    '</tbody></table></div>';
  list.querySelectorAll('[data-cash-issued]').forEach((button) => {
    button.addEventListener('click', () => markCashReceiptIssued(button.dataset.cashIssued, button.dataset.issued !== '1'));
  });
  list.querySelectorAll('[data-payment]').forEach((button) => {
    button.addEventListener('click', () => markPaymentConfirmed(button.dataset.payment, button.dataset.confirmed !== '1'));
  });
}

async function markPaymentConfirmed(id, confirmed) {
  const response = await fetch(shopApi('/api/shop-admin/payment'), {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ id, confirmed }),
  });
  const data = await readJson(response);
  if (!response.ok) {
    alert(data.error || '입금 확인 상태를 바꾸지 못했습니다.');
    return;
  }
  await fetchAdminOrders();
}

async function markCashReceiptIssued(id, issued) {
  const response = await fetch(shopApi('/api/shop-admin/cash-issued'), {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ id, issued }),
  });
  const data = await readJson(response);
  if (!response.ok) {
    alert(data.error || '발급 상태를 바꾸지 못했습니다.');
    return;
  }
  await fetchAdminOrders();
}

function renderAdminOrders(data) {
  const list = document.getElementById('admin-order-list');
  const logout = document.getElementById('admin-logout');
  if (logout) logout.hidden = false;
  adminOrdersCache = data;
  renderCashReceipts(data);
  const download = document.getElementById('admin-cash-download');
  if (download && !download.dataset.bound) {
    download.dataset.bound = '1';
    download.addEventListener('click', downloadCashReceipts);
  }
  const issueDownload = document.getElementById('admin-cash-issue-download');
  if (issueDownload && !issueDownload.dataset.bound) {
    issueDownload.dataset.bound = '1';
    issueDownload.addEventListener('click', downloadCashReceiptsToIssue);
  }
  if (!data.length) {
    list.innerHTML = '<p class="order-empty">아직 들어온 주문이 없습니다.</p>';
    return;
  }
  list.innerHTML = data.map((order) => (
    '<article class="admin-order">' +
      '<h2>' + escapeHtml(order.productName) + ' 주문</h2>' +
      '<p class="order-row-date">' + formatDate(order.createdAt) + '</p>' +
      '<dl class="order-secret-meta">' +
        '<div><dt>이름</dt><dd>' + escapeHtml(order.name) + '</dd></div>' +
        '<div><dt>연락처</dt><dd>' + escapeHtml(order.phone) + '</dd></div>' +
        (order.address ? '<div><dt>주소</dt><dd>' + escapeHtml(order.address) + '</dd></div>' : '') +
        '<div><dt>이메일</dt><dd>' + escapeHtml(order.email || '') + '</dd></div>' +
        '<div><dt>입금자명</dt><dd>' + escapeHtml(order.depositor) + '</dd></div>' +
        '<div><dt>입금</dt><dd>' + (order.paymentConfirmed ? '입금 확인' : '입금 확인 전') + '</dd></div>' +
        cashReceiptDetailRows(order, true) +
        (order.noticeStatus ? '<div><dt>안내</dt><dd>' + escapeHtml(noticeStatusLabel(order.noticeStatus)) + '</dd></div>' : '') +
      '</dl>' +
      (order.noticeText ? '<p class="order-notice-text">' + escapeHtml(order.noticeText) + '</p>' : '') +
      '<button class="detail-cta detail-cta-ghost" type="button" data-payment="' + escapeHtml(order.id) + '" data-confirmed="' + (order.paymentConfirmed ? '1' : '0') + '">' +
        (order.paymentConfirmed ? '입금 확인 되돌리기' : '입금 확인') +
      '</button> ' +
      '<button class="detail-cta detail-cta-ghost" type="button" data-delete="' + escapeHtml(order.id) + '">삭제</button>' +
    '</article>'
  )).join('');
  list.querySelectorAll('[data-delete]').forEach((button) => {
    button.addEventListener('click', () => deleteAdminOrder(button.dataset.delete));
  });
  list.querySelectorAll('[data-payment]').forEach((button) => {
    button.addEventListener('click', () => markPaymentConfirmed(button.dataset.payment, button.dataset.confirmed !== '1'));
  });
}

async function fetchAdminOrders() {
  const view = adminView;
  const error = document.getElementById('admin-error');
  const list = document.getElementById('admin-order-list');
  const response = await fetch(shopApi('/api/shop-admin/orders'), {
    method: 'POST',
    headers: adminHeaders(),
    body: '{}',
  });
  const data = await readJson(response);
  if (view !== adminView || !sessionStorage.getItem(ADMIN_TOKEN_KEY)) {
    if (list) list.innerHTML = '';
    return;
  }
  if (!response.ok) {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    const logout = document.getElementById('admin-logout');
    if (logout) logout.hidden = true;
    error.textContent = data.error || '주문내용을 불러오지 못했습니다.';
    list.innerHTML = '';
    const cashBox = document.getElementById('admin-cash-receipts');
    if (cashBox) cashBox.hidden = true;
    return;
  }
  error.textContent = '';
  renderAdminOrders(Array.isArray(data) ? data : []);
}

async function loadAdminOrders(event) {
  event.preventDefault();
  const password = document.getElementById('admin-password').value;
  const error = document.getElementById('admin-error');
  const list = document.getElementById('admin-order-list');
  error.textContent = '';
  const response = await fetch(shopApi('/api/shop-admin/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = await readJson(response);
  document.getElementById('admin-password').value = '';
  if (!response.ok || !data.token) {
    error.textContent = data.error || '주문내용을 불러오지 못했습니다.';
    list.innerHTML = '';
    return;
  }
  sessionStorage.removeItem('tunachat_shop_admin');
  sessionStorage.setItem(ADMIN_TOKEN_KEY, data.token);
  await fetchAdminOrders();
}

async function deleteAdminOrder(id) {
  if (!confirm('이 주문과 개인정보를 삭제할까요?')) return;
  const response = await fetch(shopApi('/api/shop-admin/delete'), {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ id }),
  });
  const data = await readJson(response);
  if (!response.ok) {
    alert(data.error || '주문을 삭제하지 못했습니다.');
    return;
  }
  await fetchAdminOrders();
}

async function logoutAdmin() {
  adminView += 1;
  await fetch(shopApi('/api/shop-admin/logout'), {
    method: 'POST',
    headers: adminHeaders(),
    body: '{}',
  });
  sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  sessionStorage.removeItem('tunachat_shop_admin');
  const logout = document.getElementById('admin-logout');
  if (logout) logout.hidden = true;
  const list = document.getElementById('admin-order-list');
  if (list) list.innerHTML = '';
  const cashBox = document.getElementById('admin-cash-receipts');
  const cashList = document.getElementById('admin-cash-list');
  if (cashBox) cashBox.hidden = true;
  if (cashList) cashList.innerHTML = '';
  adminOrdersCache = [];
}

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('order-form');
  if (form) {
    const product = document.getElementById('order-product');
    product.value = productFromQuery();
    product.addEventListener('change', syncOrderFields);
    syncOrderFields();
    const cashBox = document.getElementById('order-cash-receipt');
    if (cashBox) {
      cashBox.addEventListener('change', syncCashReceiptFields);
      document.querySelectorAll('input[name="cash-receipt-purpose"]').forEach((input) => {
        input.addEventListener('change', syncCashReceiptFields);
      });
      const phone = document.getElementById('order-phone');
      const number = document.getElementById('order-cash-receipt-number');
      if (phone) {
        phone.addEventListener('input', () => {
          if (!cashReceiptNumberEdited) fillCashReceiptNumberFromPhone();
          else if (number && number.value.trim() === cashReceiptPhoneSeen) cashReceiptNumberEdited = false;
          syncCashReceiptFields();
        });
      }
      if (number) {
        number.addEventListener('input', () => {
          const phoneValue = phone ? phone.value.trim() : '';
          cashReceiptNumberEdited = number.value.trim() !== '' && number.value.trim() !== phoneValue;
        });
      }
      syncCashReceiptFields();
    }
    form.addEventListener('submit', submitSecretOrder);
  }
  renderBoard();
  const adminForm = document.getElementById('admin-order-form');
  if (adminForm) {
    adminForm.addEventListener('submit', loadAdminOrders);
    const logout = document.getElementById('admin-logout');
    if (logout) logout.addEventListener('click', logoutAdmin);
    if (sessionStorage.getItem(ADMIN_TOKEN_KEY)) fetchAdminOrders();
  }
});
