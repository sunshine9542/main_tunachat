(function () {
  var STORE = "soricollage-board-posts";
  var serverPosts = null;

  function localPosts() {
    try {
      return JSON.parse(localStorage.getItem(STORE) || "[]");
    } catch (err) {
      return [];
    }
  }

  function saveLocal(posts) {
    localStorage.setItem(STORE, JSON.stringify(posts));
  }

  function hashPassword(value) {
    var text = String(value || "");
    var hash = 2166136261;
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return String(hash >>> 0);
  }

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function extraPosts() {
    if (serverPosts) {
      return serverPosts.map(function (post) {
        return {
          id: post.id,
          no: post.no,
          category: post.category,
          title: "비밀글",
          writer: post.writer,
          secret: true,
          server: true
        };
      });
    }
    return localPosts().map(function (post, index) {
      return {
        id: post.id,
        no: 5 + index,
        category: post.category,
        title: "비밀글",
        writer: post.writer,
        secret: true,
        body: post.body,
        passwordHash: post.passwordHash
      };
    }).reverse();
  }

  function allPosts() {
    return extraPosts().concat(window.COMPANY_POSTS || []);
  }

  function matches(post, category, field, query) {
    if (category && post.category !== category) return false;
    if (!query) return true;
    var title = post.secret ? "비밀글" : post.title;
    var body = post.secret ? "" : post.body;
    var hay = field === "content" ? body : field === "subject" ? title : title + " " + body;
    return hay.indexOf(query) !== -1;
  }

  function renderList() {
    var body = document.querySelector("[data-board-body]");
    if (!body) return;
    var category = document.querySelector("[name=board_category]").value;
    var field = document.querySelector("[name=board_search_select]").value;
    var query = document.querySelector("[name=board_search_input]").value.trim();
    var rows = allPosts().filter(function (post) {
      return matches(post, category, field, query);
    });
    body.innerHTML = "";
    document.querySelector("[data-empty]").hidden = rows.length > 0;
    rows.forEach(function (post) {
      var tr = document.createElement("tr");
      var title = post.secret ? "비밀글" : post.title;
      tr.innerHTML =
        "<td>" + post.no + "</td>" +
        "<td>" + escapeHtml(post.category) + "</td>" +
        '<td class="subject"><a href="board-view.html?id=' + encodeURIComponent(post.id) + '">' + escapeHtml(title) + "</a></td>" +
        "<td>" + escapeHtml(post.writer) + "</td>";
      body.appendChild(tr);
    });
  }

  function loadServerList() {
    return fetch("board-api.php?action=list", { headers: { Accept: "application/json" } })
      .then(function (res) {
        if (!res.ok) throw new Error("no api");
        return res.json();
      })
      .then(function (data) {
        if (!data || !data.ok) throw new Error("no api");
        serverPosts = data.posts || [];
      })
      .catch(function () {
        serverPosts = null;
      });
  }

  function findPost(id) {
    return allPosts().filter(function (post) { return String(post.id) === String(id); })[0];
  }

  function showPost(root, post) {
    root.innerHTML =
      "<h1>" + escapeHtml(post.title) + "</h1>" +
      "<p class=\"meta\">" + escapeHtml(post.category) + " · " + escapeHtml(post.writer) + "</p>" +
      "<div class=\"body\">" + escapeHtml(post.body) + "</div>" +
      "<p><a href=\"board.html\">목록으로</a></p>";
  }

  function askSecret(root, post) {
    root.innerHTML =
      "<h1>비밀글</h1>" +
      "<p class=\"meta\">" + escapeHtml(post.category) + " · " + escapeHtml(post.writer) + "</p>" +
      "<form class=\"secret-form\" data-secret>" +
      "<p>비밀글입니다. 비밀번호를 입력해 주세요.</p>" +
      "<input type=\"password\" name=\"password\" autocomplete=\"current-password\" placeholder=\"비밀번호\"> " +
      "<button class=\"primary-btn\" type=\"submit\">확인</button>" +
      "<p class=\"form-error\" data-secret-error hidden>비밀번호가 맞지 않습니다.</p>" +
      "</form>" +
      "<p><a href=\"board.html\">목록으로</a></p>";
    root.querySelector("[data-secret]").addEventListener("submit", function (event) {
      event.preventDefault();
      var typed = event.target.password.value;
      if (post.server) {
        fetch("board-api.php?action=view", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: post.id, password: typed })
        }).then(function (res) { return res.json().then(function (data) { return { ok: res.ok, data: data }; }); })
          .then(function (result) {
            if (!result.data || !result.data.ok) {
              root.querySelector("[data-secret-error]").hidden = false;
              return;
            }
            showPost(root, result.data.post);
          });
        return;
      }
      if (hashPassword(typed) !== post.passwordHash) {
        root.querySelector("[data-secret-error]").hidden = false;
        return;
      }
      var saved = localPosts().filter(function (item) { return item.id === post.id; })[0];
      showPost(root, {
        title: saved ? saved.title : "비밀글",
        category: post.category,
        writer: post.writer,
        body: saved ? saved.body : ""
      });
    });
  }

  function renderView() {
    var root = document.querySelector("[data-post]");
    if (!root) return;
    var id = new URLSearchParams(location.search).get("id");
    var post = findPost(id);
    if (!post && serverPosts) {
      post = serverPosts.filter(function (item) { return String(item.id) === String(id); })[0];
      if (post) post.secret = true, post.server = true;
    }
    if (!post) {
      var pub = (window.COMPANY_POSTS || []).filter(function (item) { return String(item.id) === String(id); })[0];
      if (pub) {
        showPost(root, pub);
        return;
      }
      root.innerHTML = "<p>게시물을 찾을 수 없습니다.</p><p><a href=\"board.html\">목록으로</a></p>";
      return;
    }
    if (post.secret) {
      askSecret(root, post);
      return;
    }
    showPost(root, post);
  }

  function bindWrite() {
    var form = document.querySelector("[data-write]");
    if (!form) return;
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var error = form.querySelector("[data-write-error]");
      var payload = {
        category: form.category.value,
        title: form.title.value.trim(),
        body: form.body.value.trim(),
        writer: form.writer.value.trim(),
        password: form.password.value
      };
      if (!payload.category || !payload.title || !payload.body || !payload.writer || !payload.password) {
        error.hidden = false;
        error.textContent = "분류, 제목, 내용, 작성자, 비밀번호를 모두 입력해 주세요.";
        return;
      }
      fetch("board-api.php?action=create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).then(function (res) {
        return res.json().then(function (data) { return { status: res.status, data: data }; });
      }).then(function (result) {
        if (result.data && result.data.ok) {
          location.href = "board.html";
          return;
        }
        if (result.status === 400) {
          error.hidden = false;
          error.textContent = result.data.error || "글을 저장하지 못했습니다.";
          return;
        }
        throw new Error("no api");
      }).catch(function () {
        var posts = localPosts();
        posts.push({
          id: "local-" + Date.now(),
          category: payload.category,
          title: payload.title,
          body: payload.body,
          writer: payload.writer,
          passwordHash: hashPassword(payload.password)
        });
        saveLocal(posts);
        location.href = "board.html";
      });
    });
  }

  function bindAdmin() {
    var form = document.querySelector("[data-admin]");
    if (!form) return;
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var error = form.querySelector("[data-admin-error]");
      fetch("board-api.php?action=admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: form.password.value })
      }).then(function (res) { return res.json(); })
        .then(function (data) {
          if (!data || !data.ok) {
            error.hidden = false;
            error.textContent = (data && data.error) || "비밀글을 불러오지 못했습니다.";
            return;
          }
          error.hidden = true;
          error.textContent = "";
          var box = document.querySelector("[data-admin-list]");
          if (!data.posts.length) {
            box.innerHTML = "<p>등록된 비밀글이 없습니다.</p>";
            return;
          }
          box.innerHTML = data.posts.map(function (post) {
            return "<article class=\"post\"><h2>" + escapeHtml(post.title) + "</h2><p class=\"meta\">" +
              escapeHtml(post.category) + " · " + escapeHtml(post.writer) + "</p><div class=\"body\">" +
              escapeHtml(post.body) + "</div></article>";
          }).join("");
        })
        .catch(function () {
          error.hidden = false;
          error.textContent = "관리자 화면은 카페24처럼 PHP가 실행되는 곳에서 비밀글을 보여 줍니다.";
        });
    });
  }

  var ready = Promise.resolve();
  if (document.querySelector("[data-board-body]") || document.querySelector("[data-post]")) {
    ready = loadServerList();
  }
  ready.then(function () {
    var searchBtn = document.querySelector("[data-search]");
    if (searchBtn) {
      searchBtn.addEventListener("click", renderList);
      document.querySelector("[name=board_category]").addEventListener("change", renderList);
      document.querySelector("[name=board_search_input]").addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          renderList();
        }
      });
      renderList();
    }
    renderView();
    bindWrite();
    bindAdmin();
  });
})();
