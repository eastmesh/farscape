// Evaluate against the served, initialized page after setting a mobile viewport.
(() => {
  const header = document.querySelector('#pageHeader');
  const clock = document.querySelector('#systemClock');
  clock.textContent = '12:59:59 PM';
  const viewport = document.documentElement.clientWidth;
  const controls = ['chatTab', 'timelineTab', 'globalSearchButton', 'radioButton', 'collapseHeader'];
  const errors = [];
  if (header.scrollWidth > header.clientWidth || document.documentElement.scrollWidth > viewport)
    errors.push(`overflow: header ${header.scrollWidth}/${header.clientWidth}, page ${document.documentElement.scrollWidth}/${viewport}`);
  for (const id of controls) {
    const node = document.getElementById(id), rect = node.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (rect.left < 0 || rect.right > viewport || rect.width < 20 || rect.height < 20 || !node.contains(hit))
      errors.push(`${id}: rect=${JSON.stringify(rect.toJSON())}, hit=${hit?.id}`);
  }
  const logo = document.querySelector('.brand-wordmark').getBoundingClientRect();
  if (Math.abs(logo.width / logo.height - 2966 / 326) > .1) errors.push('wordmark aspect ratio');
  return {viewport, clock: clock.textContent, errors};
})()
