module.exports = {
  background: {
    entry: 'src/pages/background/index',
    // service worker MV3 não usa HTML
  },
  content: {
    entry: 'src/pages/content/index',
  },
  options: {
    entry: 'src/pages/options/index',
    template: 'src/pages/options/index.html',
  },
  popup: {
    entry: 'src/pages/popup/index',
    template: 'public/index.html',
  },
};
