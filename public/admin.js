const tokenKey = "ve-workspace-token";
const $ = id => document.getElementById(id);
const basePath = location.pathname.replace(/\/+$/, "");
let token = sessionStorage.getItem(tokenKey) || "";

$("token").value = token;

async function api(path, method = "GET", body) {
  const options = {
    method,
    headers: {
      "authorization": "Bearer " + token,
      "content-type": "application/json"
    }
  };
  if (body !== undefined) options.body = JSON.stringify(body);

  const response = await fetch(basePath + "/api" + path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 401
      ? "کلید دسترسی معتبر نیست."
      : (data.error || "درخواست انجام نشد.");
    throw new Error(message);
  }
  return data;
}

function showError(message) {
  $("notice").textContent = message;
}

async function loadUsers() {
  const { users = [] } = await api("/users");
  const list = $("users");
  list.replaceChildren();

  if (!users.length) {
    const empty = document.createElement("li");
    empty.textContent = "هنوز کاربری ثبت نشده است.";
    list.append(empty);
    return;
  }

  for (const user of users) {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = user.name + " · " + (user.enabled ? "فعال" : "غیرفعال");
    item.append(title);

    const line = document.createElement("div");
    line.className = "copyline";
    const link = document.createElement("input");
    link.readOnly = true;
    link.dir = "ltr";
    link.value = location.origin + "/sub/" + encodeURIComponent(user.uuid);
    const copy = document.createElement("button");
    copy.className = "secondary";
    copy.textContent = "کپی لینک";
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(link.value);
        showError("لینک کپی شد.");
      } catch {
        showError("کپی خودکار انجام نشد؛ لینک را دستی کپی کنید.");
      }
    };
    line.append(link, copy);
    item.append(line);

    const actions = document.createElement("div");
    actions.className = "actions";

    const toggle = document.createElement("button");
    toggle.className = "secondary";
    toggle.textContent = user.enabled ? "غیرفعال‌سازی" : "فعال‌سازی";
    toggle.onclick = async () => {
      try {
        await api("/users/" + encodeURIComponent(user.id), "POST", {
          enabled: !Boolean(user.enabled)
        });
        await loadUsers();
      } catch (error) {
        showError(error.message);
      }
    };

    const remove = document.createElement("button");
    remove.className = "danger";
    remove.textContent = "حذف";
    remove.onclick = async () => {
      if (!confirm("این کاربر حذف شود؟")) return;
      try {
        await api("/users/" + encodeURIComponent(user.id), "DELETE");
        await loadUsers();
      } catch (error) {
        showError(error.message);
      }
    };

    actions.append(toggle, remove);
    item.append(actions);
    list.append(item);
  }
}

async function connect() {
  token = $("token").value.trim();
  if (token.length < 32) {
    showError("کلید دسترسی باید حداقل ۳۲ نویسه داشته باشد.");
    return;
  }

  sessionStorage.setItem(tokenKey, token);
  $("save").disabled = true;
  showError("در حال بررسی دسترسی…");

  try {
    await loadUsers();
    $("workspace").hidden = false;
    $("access").hidden = true;
    $("workspaceStatus").textContent = "دسترسی تأیید شد.";
    showError("");
  } catch (error) {
    sessionStorage.removeItem(tokenKey);
    token = "";
    $("workspace").hidden = true;
    $("access").hidden = false;
    $("access").open = true;
    $("workspaceStatus").textContent = "برای مشاهده منابع، دسترسی خود را تأیید کنید.";
    showError(error.message);
  } finally {
    $("save").disabled = false;
  }
}

function disconnect() {
  sessionStorage.removeItem(tokenKey);
  token = "";
  $("token").value = "";
  $("workspace").hidden = true;
  $("access").hidden = false;
  $("access").open = false;
  $("workspaceStatus").textContent = "دسترسی این نشست پایان یافت.";
  $("users").replaceChildren();
  showError("");
}

$("save").addEventListener("click", connect);
$("logout").addEventListener("click", disconnect);
$("add").addEventListener("click", async () => {
  const name = $("name").value.trim();
  if (!name) {
    showError("نام کاربر را وارد کنید.");
    return;
  }
  try {
    await api("/users", "POST", { name });
    $("name").value = "";
    await loadUsers();
    showError("کاربر اضافه شد.");
  } catch (error) {
    showError(error.message);
  }
});

if (token) {
  connect();
} else {
  $("access").open = false;
}
