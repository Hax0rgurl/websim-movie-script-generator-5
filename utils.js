// Shared utilities: rate-limiting, retry, helpers

const __rlq = [];
let __active = 0;
const __limit = 2;

export function __sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function __run() {
  if (__active >= __limit || !__rlq.length) return;
  __active++;
  const { job, res, rej } = __rlq.shift();
  try {
    res(await job());
  } catch (e) {
    rej(e);
  } finally {
    __active--;
    setTimeout(__run, 650);
  }
}

export function __enqueue(job) {
  return new Promise((res, rej) => {
    __rlq.push({ job, res, rej });
    __run();
  });
}

export async function __withRetry(fn, tries = 5, base = 800) {
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      const msg = e?.message || e?.toString() || '';
      if (!/rate limit/i.test(msg) && i > 1) throw e;
      await __sleep(base * Math.pow(1.6, i));
    }
  }
  throw new Error('Failed after retries');
}

export async function wsChat(args) {
  return __enqueue(() => __withRetry(() => window.websim.chat.completions.create(args)));
}

export async function wsImageGen(args) {
  return __enqueue(() => __withRetry(() => window.websim.imageGen(args)));
}

export async function wsVideoGen(args) {
  // Prefer the structured API: window.websim.videoGen.create(...)
  if (window.websim && window.websim.videoGen && typeof window.websim.videoGen.create === 'function') {
    return __enqueue(() => __withRetry(() => window.websim.videoGen.create(args)));
  }

  // Fallback: older style window.websim.videoGen(...)
  if (window.websim && typeof window.websim.videoGen === 'function') {
    return __enqueue(() => __withRetry(() => window.websim.videoGen(args)));
  }

  // No native videoGen API available in this project environment.
  // Instead of throwing and causing unhandled rejections, gracefully fall back
  // to returning the provided image URL so the rest of the pipeline can still run.
  console.warn('window.websim.videoGen is not available; falling back to still-image "video" source.');
  const fallbackUrl = args.image_url || args.promptImageUrl || '';
  return { url: fallbackUrl };
}

export function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

export async function urlToDataUrl(url) {
  try {
    const u = new URL(url);
    const blocked = ['page-images.websim.com'].some(h => u.hostname.endsWith(h));
    if (blocked) return null;
    const response = await fetch(url, { mode: 'cors' });
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise((res, rej) => {
      const r = new FileReader();
      r.onloadend = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function getSceneKey(env) {
  return (env || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function buildCharacterSpec(c) {
  const p = c.physical || {}, cl = c.clothing || {};
  return `Character: ${c.name}.
Physical: AGE ${p.age || 'N/A'}; SEX ${p.sex || 'N/A'}; HAIR ${p.hair || 'N/A'}; EYES ${p.eyes || 'N/A'}; NOSE ${p.nose || 'N/A'}; MOUTH ${p.mouth || 'N/A'}; BODY ${p.body || 'N/A'}; TYPE ${p.bodyType || 'N/A'}.
Clothing (WARDROBE LOCK – IMMUTABLE): SHIRT ${cl.shirtColor || 'N/A'} ${cl.shirtType || ''}; PANTS ${cl.pants || 'N/A'} ${cl.pantsColorTypeLength || ''}; SKIRT ${cl.skirt || 'N/A'} ${cl.skirtColor || ''} ${cl.skirtTypeLength || ''}; SHORTS ${cl.shorts || 'N/A'} ${cl.shortsType || ''} ${cl.shortsLength || ''}.`;
}