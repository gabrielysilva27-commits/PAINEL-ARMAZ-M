(() => {
  function setGroupOpen(group, parent, open) {
    group.classList.toggle('open', !!open);
    parent.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function mount() {
    if (document.querySelector('.control-nav-group')) return;
    const anchor =
      document.querySelector('[data-view="receiving-quality"]') ||
      document.querySelector('[data-view="quality-rounds"]') ||
      document.querySelector('[data-view="abc"]');
    const main = document.querySelector('main');
    if (!anchor || !main) return setTimeout(mount, 160);

    const group = document.createElement('div');
    group.className = 'control-nav-group open';

    const parent = document.createElement('button');
    parent.type = 'button';
    parent.className = 'nav-link control-nav-parent';
    parent.innerHTML = '<span>▣</span> Controle <span class="control-chevron">⌄</span>';
    parent.setAttribute('aria-expanded', 'true');
    parent.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      setGroupOpen(group, parent, !group.classList.contains('open'));
    };

    const submenu = document.createElement('div');
    submenu.className = 'control-submenu';
    group.append(parent, submenu);
    anchor.insertAdjacentElement('afterend', group);
  }

  setTimeout(mount, 300);
})();