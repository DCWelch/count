// Load the local sound once. Playback starts only in response to a count tap.
const sample = fetch('./sounds/count-pop.wav').then(response => {
  if (!response.ok) throw new Error('Sound unavailable');
  return response.arrayBuffer();
}).catch(() => null);
let context, decoded;
function playPop() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    context ||= new AudioContext();
    const resumed = context.resume();
    decoded ||= sample.then(data => data ? context.decodeAudioData(data) : null);
    Promise.all([resumed, decoded]).then(([, buffer]) => {
      if (!buffer) return;
      const source = context.createBufferSource();
      const gain = context.createGain();
      gain.gain.value = 0.6;
      source.buffer = buffer;
      source.connect(gain).connect(context.destination);
      source.onended = () => { source.disconnect(); gain.disconnect(); };
      source.start();
    }).catch(() => {});
  } catch { /* Audio restrictions must never prevent a count. */ }
}
export function countFeedback(button) {
  playPop();
  const bounds = button.getBoundingClientRect();
  const particle = document.createElement('span');
  particle.className = 'count-feedback';
  particle.textContent = '+1';
  particle.setAttribute('aria-hidden', 'true');
  particle.style.left = `${bounds.left + bounds.width / 2}px`;
  particle.style.top = `${bounds.top}px`;
  document.body.append(particle);
  particle.addEventListener('animationend', () => particle.remove(), { once: true });
  // Cleanup also works when animations are disabled or the tab is suspended.
  setTimeout(() => particle.remove(), 650);
}
