/*
 * theme.js：深色與淺色主題切換
 *
 * 顏色全部寫在 css/theme.css，這裡只負責在 <html> 上標記 data-theme。
 * 沒選過時跟隨系統設定；選過就記在瀏覽器裡，下次打開沿用。
 */

const THEME_STORAGE_KEY = "lossy-compression-theme";

/* 讀出上次選的主題；沒選過時是 null。 */
function readSavedTheme() {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch (error) {
    return null; // 有些瀏覽器設定會禁止儲存
  }
}

/* 記住選擇。 */
function saveTheme(theme) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch (error) {
    // 存不了也沒關係，只是下次要重新選
  }
}

/* 目前實際顯示的主題。 */
function currentTheme() {
  const chosen = document.documentElement.getAttribute("data-theme");
  if (chosen === "dark" || chosen === "light") {
    return chosen;
  }
  if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

/* 按鈕上寫的是「按下去會變成什麼」。 */
function updateThemeButton() {
  if (currentTheme() === "dark") {
    setText("theme-button", "切換淺色");
  } else {
    setText("theme-button", "切換深色");
  }
}

/* onChange 會在主題改變後呼叫，讓上傳區的圖案重新上色。 */
function setupTheme(onChange) {
  const saved = readSavedTheme();
  if (saved === "dark" || saved === "light") {
    document.documentElement.setAttribute("data-theme", saved);
  }
  updateThemeButton();
  byId("theme-button").addEventListener("click", function () {
    let next = "dark";
    if (currentTheme() === "dark") {
      next = "light";
    }
    document.documentElement.setAttribute("data-theme", next);
    saveTheme(next);
    updateThemeButton();
    onChange();
  });
}
