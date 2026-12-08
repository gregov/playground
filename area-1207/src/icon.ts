/** The page's icon: the radar the unit watches, drawn in code like everything else. A dark scope, its rings and cross
 *  in phosphor green, the sweep going round with its trail fading behind it, and a contact in amber, just caught.
 *  Bold enough to read at sixteen pixels. The game and the manual both use it. */
export function drawIcon(): void {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const c = 32;

  // the ground: a dark tile with rounded corners, a little lighter in the middle
  const ground = ctx.createRadialGradient(c, c, 4, c, c, 44);
  ground.addColorStop(0, '#10241a');
  ground.addColorStop(1, '#04070a');
  ctx.fillStyle = ground;
  ctx.beginPath();
  ctx.roundRect(0, 0, 64, 64, 13);
  ctx.fill();

  // the scope
  const r = 27;
  ctx.fillStyle = '#061209';
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fill();

  // the sweep's trail: thin slices, fainter the further behind the beam
  const beam = -Math.PI / 4; // pointing up and to the right
  const trail = Math.PI * 0.75;
  const slices = 40;
  for (let i = 0; i < slices; i++) {
    const a0 = beam - trail * ((i + 1) / slices);
    const a1 = beam - trail * (i / slices) + 0.01;
    ctx.fillStyle = `rgba(141, 251, 160, ${0.75 * (1 - i / slices) ** 1.3})`;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, r - 1, a0, a1);
    ctx.closePath();
    ctx.fill();
  }

  // the rings and the cross
  ctx.strokeStyle = '#2f6a45';
  ctx.lineWidth = 2;
  for (const ring of [r * 0.62, r * 0.3]) {
    ctx.beginPath();
    ctx.arc(c, c, ring, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(c - r, c);
  ctx.lineTo(c + r, c);
  ctx.moveTo(c, c - r);
  ctx.lineTo(c, c + r);
  ctx.stroke();

  // the beam itself, bright
  ctx.strokeStyle = '#d6ffde';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c + Math.cos(beam) * (r - 1), c + Math.sin(beam) * (r - 1));
  ctx.stroke();

  // the rim
  ctx.strokeStyle = '#8dfba0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.stroke();

  // a contact, just behind the beam: amber, glowing
  const bx = c + Math.cos(beam - 0.35) * r * 0.55;
  const by = c + Math.sin(beam - 0.35) * r * 0.55;
  ctx.shadowColor = '#ffb23f';
  ctx.shadowBlur = 8;
  ctx.fillStyle = '#ffb23f';
  ctx.beginPath();
  ctx.arc(bx, by, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff1d1';
  ctx.beginPath();
  ctx.arc(bx - 1, by - 1, 1.6, 0, Math.PI * 2);
  ctx.fill();

  document.querySelector<HTMLLinkElement>('#icon')?.setAttribute('href', canvas.toDataURL('image/png'));
}
