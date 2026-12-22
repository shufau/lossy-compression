/*
 * views.js：切換畫面
 *
 * 畫面分兩層：
 *   第一層選「照片」或「影片」（上方的分頁）
 *   第二層選「壓縮」或「解壓縮」（頁面裡的切換按鈕）
 * 兩層合起來一共四個畫面，名稱同時也是網址 # 後面的文字。
 */

const VIEWS = [
  { name: "photo", section: "photo" },        // 照片壓縮
  { name: "photo-unpack", section: "photo" }, // 照片解壓縮
  { name: "video", section: "video" },        // 影片壓縮
  { name: "video-unpack", section: "video" }  // 影片解壓縮
];

/* 找出名稱對應的畫面；找不到時回到第一個。 */
function findView(name) {
  for (let i = 0; i < VIEWS.length; i += 1) {
    if (VIEWS[i].name === name) {
      return VIEWS[i];
    }
  }
  return VIEWS[0];
}

/* 標示連結是不是目前所在的位置，外觀由 base.css 決定。 */
function markCurrent(linkId, isCurrent) {
  if (isCurrent) {
    byId(linkId).setAttribute("aria-current", "page");
  } else {
    byId(linkId).removeAttribute("aria-current");
  }
}

/* 切換到指定的畫面。 */
function showView(name) {
  const current = findView(name);
  for (let i = 0; i < VIEWS.length; i += 1) {
    const isCurrent = VIEWS[i] === current;
    setVisible("view-" + VIEWS[i].name, isCurrent);
    markCurrent("mode-" + VIEWS[i].name, isCurrent);
  }
  const sections = ["photo", "video"];
  for (let i = 0; i < sections.length; i += 1) {
    const isCurrent = sections[i] === current.section;
    setVisible("page-" + sections[i], isCurrent);
    markCurrent("link-" + sections[i], isCurrent);
  }

  // 離開的畫面不要繼續播放
  byId("video-original").pause();
  byId("video-restored").pause();
  stopUnpackPlayback();

  if (window.location.hash !== "#" + current.name) {
    window.location.hash = current.name;
  }
  window.scrollTo(0, 0);
  drawAllArt();
}

/* 依照網址 # 後面的文字切換，重新整理後才會留在同一個畫面。 */
function showViewFromAddress() {
  showView(window.location.hash.slice(1));
}
