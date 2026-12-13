const ORDER_KEY = 'tunachat_shop_orders';

const PRODUCTS = {
  writing: { name: '힐링라이팅', needsAddress: true },
  drawing: { name: '힐링드로잉', needsAddress: true },
  recording: { name: '힐링레코딩', needsAddress: false },
};

function readOrders() {
  try {
    const raw = JSON.parse(localStorage.getItem(ORDER_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch (e) {
    return [];
  }
}

function writeOrders(orders) {
  localStorage.setItem(ORDER_KEY, JSON.stringify(orders));
}

function bytesToHex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password, salt) {
  const data = new TextEncoder().encode(salt + ':' + password);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(digest);
}

function productFromQuery() {
  const value = new URLSearchParams(location.search).get('product');
  return PRODUCTS[value] ? value : 'writing';
}

function syncOrderFields() {
  const product = document.getElementById('order-product');
  const addressWrap = document.getElementById('order-address-wrap');
  const emailWrap = document.getElementById('order-email-wrap');
  if (!product || !addressWrap || !emailWrap) return;
  const needsAddress = PRODUCTS[product.value].needsAddress;
  addressWrap.hidden = !needsAddress;
  emailWrap.hidden = needsAddress;
  document.getElementById('order-address').required = needsAddress;
  document.getElementById('order-email').required = !needsAddress;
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
  const error = document.getElementById('order-error');
  error.textContent = '';

  if (!PRODUCTS[product] || !name || !phone || !depositor || password.length < 4) {
    error.textContent = '이름, 연락처, 입금자명, 비밀번호를 확인해 주세요. 비밀번호는 4자 이상입니다.';
    return;
  }
  if (PRODUCTS[product].needsAddress && !address) {
    error.textContent = '받을 주소를 적어 주세요.';
    return;
  }
  if (!PRODUCTS[product].needsAddress && !email) {
    error.textContent = '쿠폰을 받을 이메일을 적어 주세요.';
    return;
  }
  if (password !== password2) {
    error.textContent = '비밀번호가 서로 다릅니다.';
    return;
  }

  const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(8)));
  const order = {
    id: 'o' + Date.now(),
    product,
    productName: PRODUCTS[product].name,
    name,
    phone,
    address: PRODUCTS[product].needsAddress ? address : '',
    email: PRODUCTS[product].needsAddress ? '' : email,
    depositor,
    salt,
    passwordHash: await hashPassword(password, salt),
    createdAt: new Date().toISOString(),
  };
  const orders = readOrders();
  orders.unshift(order);
  writeOrders(orders);
  sessionStorage.setItem('tunachat_shop_order_done', order.id);
  location.href = 'shop-board.html?done=' + encodeURIComponent(order.id);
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

function renderBoard() {
  const list = document.getElementById('order-board-list');
  if (!list) return;
  const orders = readOrders();
  const doneId = new URLSearchParams(location.search).get('done') || sessionStorage.getItem('tunachat_shop_order_done');
  const done = document.getElementById('order-done');
  if (done && doneId && orders.some((order) => order.id === doneId)) {
    done.hidden = false;
  }
  if (!orders.length) {
    list.innerHTML = '<p class="order-empty">아직 남긴 비밀글이 없습니다.</p>';
    return;
  }
  list.innerHTML = orders.map((order) => (
    '<button type="button" class="order-row" data-id="' + order.id + '">' +
      '<span class="order-lock">비밀글</span>' +
      '<span class="order-row-title">' + order.productName + ' 주문</span>' +
      '<span class="order-row-date">' + formatDate(order.createdAt) + '</span>' +
    '</button>'
  )).join('');
  list.querySelectorAll('.order-row').forEach((button) => {
    button.addEventListener('click', () => openSecretOrder(button.dataset.id));
  });
}

async function openSecretOrder(id) {
  const order = readOrders().find((item) => item.id === id);
  const panel = document.getElementById('order-secret-panel');
  if (!order || !panel) return;
  const password = prompt('비밀글 비밀번호를 입력해 주세요.');
  if (password == null) return;
  const hash = await hashPassword(password, order.salt);
  if (hash !== order.passwordHash) {
    alert('비밀번호가 올바르지 않습니다.');
    return;
  }
  const extra = order.address
    ? '<div><dt>주소</dt><dd></dd></div>'
    : '<div><dt>이메일</dt><dd></dd></div>';
  panel.hidden = false;
  panel.innerHTML =
    '<h2>비밀글</h2>' +
    '<dl class="order-secret-meta">' +
      '<div><dt>상품</dt><dd></dd></div>' +
      '<div><dt>이름</dt><dd></dd></div>' +
      '<div><dt>연락처</dt><dd></dd></div>' +
      extra +
      '<div><dt>입금자명</dt><dd></dd></div>' +
    '</dl>' +
    '<div class="order-transfer">' +
      '<h3>송금 안내</h3>' +
      '<p>아래 계좌로 송금해 주세요. 입금자명은 주문에 적은 이름으로 보내 주세요.</p>' +
      '<dl class="order-secret-meta">' +
        '<div><dt>은행</dt><dd class="shop-price-value" aria-label="은행"></dd></div>' +
        '<div><dt>계좌번호</dt><dd class="shop-price-value" aria-label="계좌번호"></dd></div>' +
        '<div><dt>예금주</dt><dd class="shop-price-value" aria-label="예금주"></dd></div>' +
      '</dl>' +
      '<p>입금이 확인되면 라이팅과 드로잉은 책과 쿠폰을 택배로, 레코딩은 쿠폰을 이메일로 보냅니다.</p>' +
    '</div>';
  const values = panel.querySelectorAll('.order-secret-meta dd');
  values[0].textContent = order.productName;
  values[1].textContent = order.name;
  values[2].textContent = order.phone;
  values[3].textContent = order.address || order.email;
  values[4].textContent = order.depositor;
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('order-form');
  if (form) {
    const product = document.getElementById('order-product');
    product.value = productFromQuery();
    product.addEventListener('change', syncOrderFields);
    syncOrderFields();
    form.addEventListener('submit', submitSecretOrder);
  }
  renderBoard();
});
