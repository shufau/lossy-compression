/*
 * main.js：網站的起點，最後一個載入，負責啟動每一個功能
 */

setupTheme(drawAllArt);
preventStrayDrops();
setupPhotoPage();
setupPhotoUnpack();
setupVideoPage();
setupVideoUnpack();
showViewFromAddress();
window.addEventListener("hashchange", showViewFromAddress);
window.addEventListener("resize", drawAllArt);
