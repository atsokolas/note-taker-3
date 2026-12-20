// Shared by the Avlio sky and Noeis wall. The existing sky mask clips only
// the back band. The middle and foreground pass in front of the landscape.
const snow = [
  { count: 300, speed: [13,21], sway: [3,7], frequency: [.5,1.1], size: [.7,1.25], opacity: [.4,.7], wind: .45, radius: 1.6 },
  { count: 120, speed: [24,38], sway: [7,15], frequency: [.45,.9], size: [.85,1.4], opacity: [.7,.95], wind: .75, radius: 2.8 },
  { count: 14, speed: [46,70], sway: [14,26], frequency: [.25,.6], size: [.8,1.4], opacity: [.28,.5], wind: 1.1, radius: 9 }
];
const gust = t => Math.max(.25, 1 + .45*Math.sin(t*.31) + .28*Math.sin(t*.83+1.3) + .12*Math.sin(t*2.1+.4));
const between = ([a,b]) => a + Math.random() * (b-a);

function sprite(radius, color) {
  const image = document.createElement('canvas');
  const side = image.width = image.height = Math.ceil(radius*2 + 4);
  const ctx = image.getContext('2d');
  const gradient = ctx.createRadialGradient(side/2,side/2,0,side/2,side/2,radius);
  const soft = radius > 4;
  gradient.addColorStop(0, 'rgba(' + color + ',' + (soft ? .55 : 1) + ')');
  gradient.addColorStop(.5, 'rgba(' + color + ',' + (soft ? .4 : .85) + ')');
  gradient.addColorStop(1, 'rgba(' + color + ',0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,side,side);
  return image;
}

function snowfall(width, height, density, painted) {
  const scale = Math.min(height/320, painted ? 1.55 : Infinity);
  return snow.map((layer, index) => {
    const flakes = Array.from({length: Math.round(layer.count * density)}, () => ({
      x: Math.random()*width, y: Math.random()*height, phase: Math.random()*Math.PI*2,
      speed: between(layer.speed)*scale, size: between(layer.size)*(painted ? 1.24 : 1),
      sway: between(layer.sway)*height/320, frequency: between(layer.frequency), opacity: between(layer.opacity)
    }));
    let image, lastColor;
    return (ctx, dt, t, wind, night) => {
      const color = night ? '196,208,236' : '250,252,255';
      if (color !== lastColor) { image = sprite(layer.radius, color); lastColor = color; }
      const drift = (2.5+wind*.95)*layer.wind*gust(t-(2-index)*.7);
      for (const f of flakes) {
        f.x += dt*drift;
        f.y += dt*f.speed*(1+.18*Math.sin(t*1.3+f.phase));
        if (f.y > height+16) { f.y = -16; f.x = Math.random()*width; }
        const sway = Math.sin(f.frequency*t+f.phase) + .35*Math.sin(f.frequency*2.3*t+f.phase*1.7);
        const x = ((f.x + f.sway*sway + width+48) % (width+32)) - 16;
        const size = image.width*f.size;
        ctx.globalAlpha = f.opacity;
        ctx.drawImage(image,x-size/2,f.y-size/2,size,size);
      }
      ctx.globalAlpha = 1;
    };
  });
}

function rainfall(width, height, density, painted, storm, direction) {
  const count = Math.round(Math.min(510, (painted ? 340 : 170) * density * (storm ? 2 : 1)));
  const bands = painted
    ? [[0,.48,.34,.8], [.48,.9,.32,1.05], [.9,1,.43,1.65]]
    : [[0,.6,storm ? .2 : .16,.7], [.6,1,storm ? .42 : .34,1.1]];
  return bands.map(([lo,hi,opacity,weight]) => {
    const drops = Array.from({length: Math.round(count*hi)-Math.round(count*lo)}, () => {
      const z = between([lo,hi]);
      return {
        x: Math.random()*width, y: Math.random()*height,
        speed: (storm ? 1.2 : 1)*(painted ? 280+1050*z*z : (430+420*z)*height/320),
        length: painted ? 7+40*z*z*z : (8+16*z)*height/320
      };
    });
    return (ctx, dt, t, wind, night) => {
      const slant = direction*wind*.012*(storm ? gust(t*1.4) : 1);
      ctx.lineWidth = weight;
      ctx.strokeStyle = 'rgba(' + (night ? '178,192,218' : '214,224,238') + ',' + opacity + ')';
      ctx.beginPath();
      for (const d of drops) {
        d.y += dt*d.speed;
        d.x += dt*d.speed*slant;
        if (d.y > height+d.length) { d.y = 0; d.x = Math.random()*width; }
        if (d.x > width+20) d.x -= width+40;
        if (d.x < -20) d.x += width+40;
        ctx.moveTo(d.x,d.y);
        ctx.lineTo(d.x-d.length*slant,d.y-d.length);
      }
      ctx.stroke();
    };
  });
}

export function precipitation(width, height, condition, sky, direction = 1) {
  const density = sky ? Math.min(1.5,Math.max(.54,Math.sqrt(width*height/1e6))) : Math.max(.4,width/1200);
  const layers = condition === 'snow' ? snowfall(width,height,density,!!sky)
    : rainfall(width,height,density,!!sky,condition === 'storm',direction);
  let time = 0;
  return (ctx, dt, wind, night) => {
    time += dt;
    if (sky) { ctx.save(); ctx.clip(sky); }
    layers[0](ctx,dt,time,wind,night);
    if (sky) ctx.restore();
    for (let i=1; i<layers.length; i++) layers[i](ctx,dt,time,wind,night);
  };
}
