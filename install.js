'use strict';
const installButtons = document.querySelectorAll('[data-install-app]');
const installDialog = document.querySelector('#install-help');
const installedDisplay = window.matchMedia('(display-mode: standalone)');
let installPrompt;

function updateInstallButtons() {
  const isInstalled = installedDisplay.matches || navigator.standalone === true;
  for (const button of installButtons) button.hidden = isInstalled;
}

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});

window.addEventListener('appinstalled', () => {
  installPrompt = null;
  for (const button of installButtons) button.hidden = true;
  if (installDialog.open) installDialog.close();
});

installedDisplay.addEventListener('change', updateInstallButtons);
updateInstallButtons();

for (const button of installButtons) {
  button.addEventListener('click', async () => {
    if (!installPrompt) {
      installDialog.showModal();
      return;
    }
    const prompt = installPrompt;
    installPrompt = null;
    try {
      await prompt.prompt();
    } catch {
      installDialog.showModal();
    }
  });
}
