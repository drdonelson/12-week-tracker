(() => {
  const keys = ['execution-tracker-v1', 'execution-tracker-items-v1'];
  const raw = Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)]));
  if (Object.values(raw).every((entry) => entry === null)) {
    alert('No legacy tracker data was found in this browser on this site.');
    return;
  }
  const backup = { format: 'execution-tracker-legacy', exportedAt: new Date().toISOString(), raw };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'execution-tracker-legacy.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
})();
