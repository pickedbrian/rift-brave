// 键盘输入：按住状态、按下事件、双击检测
const down = new Set();
const pressed = new Set();
const lastTap = {};
const doubleTapped = new Set();
const CAPTURE = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Tab']);

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (CAPTURE.has(code)) e.preventDefault();
  if (e.repeat) return;
  if (!down.has(code)) {
    pressed.add(code);
    const now = performance.now();
    if (lastTap[code] && now - lastTap[code] < 260) doubleTapped.add(code);
    lastTap[code] = now;
  }
  down.add(code);
});
window.addEventListener('keyup', (e) => down.delete(e.code));
window.addEventListener('blur', () => down.clear());

export const input = {
  isDown: (c) => down.has(c),
  wasPressed: (c) => pressed.has(c),
  dodgePressed: () => pressed.has('ShiftLeft') || pressed.has('ShiftRight'),
  wasDoubleTapped: (c) => doubleTapped.has(c),
  // 每帧末尾调用
  endFrame() { pressed.clear(); doubleTapped.clear(); },
  axis() {
    let x = 0, z = 0;
    if (down.has('ArrowLeft')) x -= 1;
    if (down.has('ArrowRight')) x += 1;
    if (down.has('ArrowUp')) z -= 1;
    if (down.has('ArrowDown')) z += 1;
    return { x, z };
  },
};
