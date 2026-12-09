/**
 * Job photos, kept on the phone in IndexedDB: too big for the main store.
 * Each photo belongs to a job and, for the guided shots, to one slot of the walkaround.
 */

/** `optional` shots, like a charging cable, are offered but never counted as missing. */
export type Shot = { id: string; label: string; group: string; optional?: boolean };

export const SHOT_GROUPS = ['ID and mileage', 'Outside', 'Wheels', 'Inside', 'Boot and kit', 'At delivery'] as const;

export const SHOTS: Shot[] = [
  { id: 'plate', label: 'Number plate', group: 'ID and mileage' },
  { id: 'vin', label: 'VIN', group: 'ID and mileage' },
  { id: 'miles-in', label: 'Mileage at collection', group: 'ID and mileage' },
  { id: 'front', label: 'Front', group: 'Outside' },
  { id: 'front-left', label: 'Front left', group: 'Outside' },
  { id: 'left', label: 'Left side', group: 'Outside' },
  { id: 'rear-left', label: 'Rear left', group: 'Outside' },
  { id: 'rear', label: 'Rear', group: 'Outside' },
  { id: 'rear-right', label: 'Rear right', group: 'Outside' },
  { id: 'right', label: 'Right side', group: 'Outside' },
  { id: 'front-right', label: 'Front right', group: 'Outside' },
  { id: 'wheel-fl', label: 'Front left wheel', group: 'Wheels' },
  { id: 'wheel-fr', label: 'Front right wheel', group: 'Wheels' },
  { id: 'wheel-rl', label: 'Rear left wheel', group: 'Wheels' },
  { id: 'wheel-rr', label: 'Rear right wheel', group: 'Wheels' },
  { id: 'dash', label: 'Dashboard warning lights', group: 'Inside' },
  { id: 'seats-front', label: 'Front seats', group: 'Inside' },
  { id: 'seats-rear', label: 'Rear seats', group: 'Inside' },
  { id: 'keys', label: 'Keys', group: 'Inside' },
  { id: 'boot', label: 'Boot', group: 'Boot and kit' },
  { id: 'spare', label: 'Spare wheel', group: 'Boot and kit' },
  { id: 'sealant', label: 'Compressor and tyre sealant', group: 'Boot and kit' },
  { id: 'wheel-lock', label: 'Locking wheel nut (if any)', group: 'Boot and kit', optional: true },
  { id: 'cable', label: 'Charging cable (if any)', group: 'Boot and kit', optional: true },
  { id: 'miles-out', label: 'Mileage at delivery', group: 'At delivery' },
  { id: 'dropped', label: 'Car at drop-off', group: 'At delivery' },
];

/** The shots every job should have. */
export const NEEDED = SHOTS.filter((s) => !s.optional);

export const MAX_PHOTOS = 40;

export type Photo = {
  id: string;
  jobId: string;
  /** A guided shot's id, or 'extra' for damage and anything else. */
  slot: string;
  takenAt: number;
  blob: Blob;
  note?: string;
};

const DB = 'plateway-photos';
const STORE = 'photos';
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: 'id' });
      s.createIndex('jobId', 'jobId');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbp = null;
      reject(req.error);
    };
  });
  return dbp;
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

/** Tells every open photo count that something changed. */
const changed = (jobId: string) => window.dispatchEvent(new CustomEvent('photos-changed', { detail: jobId }));

export async function jobPhotos(jobId: string): Promise<Photo[]> {
  const all = await run<Photo[]>('readonly', (s) => s.index('jobId').getAll(jobId));
  return all.sort((a, b) => a.takenAt - b.takenAt);
}

export async function savePhoto(p: Photo) {
  await run('readwrite', (s) => s.put(p));
  // Ask the phone not to clear photos when space runs low. Harmless if it says no.
  navigator.storage?.persist?.().catch(() => {});
  changed(p.jobId);
}

export async function deletePhoto(p: Photo) {
  await run('readwrite', (s) => s.delete(p.id));
  changed(p.jobId);
}

/**
 * Shrinks a camera photo to at most 2000px on the long side and stamps the job and time in the corner,
 * so a photo shared on its own still says which job it was.
 */
export async function preparePhoto(file: File, stamp: string): Promise<Blob> {
  // Phones save a turned photo as sideways pixels plus a note saying which way is up. An <img> follows
  // that note, so drawing it onto the canvas turns the pixels themselves upright. The saved copy then
  // shows the right way up everywhere, even in apps that ignore the note.
  const bmp = await uprightImage(file);
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.drawImage(bmp.img, 0, 0, w, h);
  URL.revokeObjectURL(bmp.img.src);
  const size = Math.max(14, Math.round(Math.min(w, h) * 0.028));
  g.font = `600 ${size}px -apple-system, system-ui, sans-serif`;
  const pad = Math.round(size * 0.5);
  const tw = g.measureText(stamp).width;
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillRect(pad, h - size - pad * 3, tw + pad * 2, size + pad * 2);
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.fillText(stamp, pad * 2, h - pad * 2 - size / 2);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the photo.'))), 'image/jpeg', 0.82));
}

async function uprightImage(file: File) {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  await img.decode();
  return { img, width: img.naturalWidth, height: img.naturalHeight };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** "12000555-07-front-left-wheel.jpg": sorts in walkaround order in Photos and Files. */
export function fileName(ref: string, n: number, label: string) {
  return `${slug(ref) || 'job'}-${String(n).padStart(2, '0')}-${slug(label)}.jpg`;
}
