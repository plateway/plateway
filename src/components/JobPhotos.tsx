import { useEffect, useMemo, useRef, useState } from 'react';
import { deletePhoto, fileName, jobPhotos, MAX_PHOTOS, NEEDED, preparePhoto, savePhoto, SHOT_GROUPS, SHOTS, type Photo } from '../lib/photos';
import { fmtDate, fmtTime, todayLondon } from '../lib/time';
import type { Job } from '../lib/types';
import { uid } from '../store';
import { Icon, toast } from './bits';

/** A job's photos, kept up to date when any of them change. */
function usePhotos(jobId: string) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => jobPhotos(jobId).then((p) => live && setPhotos(p)).catch(() => live && setPhotos([]));
    load();
    const on = (e: Event) => (e as CustomEvent).detail === jobId && load();
    window.addEventListener('photos-changed', on);
    return () => {
      live = false;
      window.removeEventListener('photos-changed', on);
    };
  }, [jobId]);
  return photos;
}

/** Object URLs for thumbnails, freed when the photos change or the screen closes. */
function useUrls(photos: Photo[] | null) {
  const urls = useMemo(() => new Map((photos ?? []).map((p) => [p.id, URL.createObjectURL(p.blob)])), [photos]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

const labelOf = (slot: string) => SHOTS.find((s) => s.id === slot)?.label ?? 'Damage or other';

/** Guided shots in walkaround order, then extras by time. */
function ordered(photos: Photo[]) {
  const guided = SHOTS.map((s) => photos.find((p) => p.slot === s.id)).filter((p): p is Photo => !!p);
  return [...guided, ...photos.filter((p) => p.slot === 'extra')];
}

/** The row on a job card: how many photos, what is still to take, and the way in. */
export function PhotosRow({ job, no, compact }: { job: Job; no: number; compact?: boolean }) {
  const photos = usePhotos(job.id);
  const [open, setOpen] = useState(false);
  const guided = NEEDED.filter((s) => photos?.some((p) => p.slot === s.id)).length;
  const extra = photos?.filter((p) => p.slot === 'extra').length ?? 0;
  const missing = NEEDED.filter((s) => !photos?.some((p) => p.slot === s.id));
  const aria = `Photos for job ${no}${job.ref ? ` #${job.ref}` : ''}: ${guided} of ${NEEDED.length} guided shots${extra ? `, ${extra} extra` : ''}`;
  if (compact) {
    const count = photos?.length ?? 0;
    const allGuided = guided >= NEEDED.length;
    const text = count ? (guided > 0 ? `${guided}/${NEEDED.length}` : `${extra} pic${extra === 1 ? '' : 's'}`) : 'Photos';
    return (
      <>
        <button
          type="button"
          className={`job-dock-btn solid${allGuided ? ' on-green' : count ? ' on-photos' : ''}`}
          onClick={() => setOpen(true)}
          aria-label={aria}
          title={count ? `Photos: ${guided} of ${NEEDED.length}${extra ? ` · ${extra} extra` : ''}` : 'Photos'}
        >
          <Icon name="camera" size={17} />
          <span className="num">{text}</span>
          {count > 0 && (
            <span className="dock-prog" aria-hidden="true">
              <i style={{ width: `${Math.min(100, (guided / NEEDED.length) * 100)}%` }} />
            </span>
          )}
        </button>
        {open && <PhotosDialog job={job} no={no} onClose={() => setOpen(false)} />}
      </>
    );
  }
  return (
    <>
      <button type="button" className="photos-row" onClick={() => setOpen(true)} aria-label={aria}>
        <span className="photos-row-h">
          <Icon name="camera" size={17} /> Photos
          <em className="num">
            {photos?.length ? `${guided} of ${NEEDED.length}${extra ? ` · ${extra} extra` : ''}` : 'Walkaround'}
          </em>
        </span>
        {!!photos?.length && (
          <>
            <span className="photos-bar" aria-hidden="true">
              <i style={{ width: `${(guided / NEEDED.length) * 100}%` }} />
            </span>
            {missing.length > 0 && <small>Still to take: {missing.slice(0, 2).map((s) => s.label).join(', ')}{missing.length > 2 ? ` and ${missing.length - 2} more` : ''}</small>}
          </>
        )}
      </button>
      {open && <PhotosDialog job={job} no={no} onClose={() => setOpen(false)} />}
    </>
  );
}

function PhotosDialog({ job, no, onClose }: { job: Job; no: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const target = useRef<{ slot: string; replace?: Photo } | null>(null);
  const photos = usePhotos(job.id);
  const urls = useUrls(photos);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const list = photos ?? [];
  const full = list.length >= MAX_PHOTOS;
  const next = NEEDED.find((s) => !list.some((p) => p.slot === s.id));
  const title = [job.ref ? `#${job.ref}` : `Job ${no}`, job.reg].filter(Boolean).join(' · ');

  const take = (slot: string, replace?: Photo) => {
    if (full && !replace) return toast(`That's the most for one job (${MAX_PHOTOS}). Delete one to take another.`);
    target.current = { slot, replace };
    camera.current?.click();
  };

  const add = async (files: FileList | null, slotFor: (i: number) => string, replace?: Photo) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const room = replace ? 1 : MAX_PHOTOS - list.length;
      const picked = [...files].slice(0, room);
      for (const [i, f] of picked.entries()) {
        const slot = slotFor(i);
        const at = f.lastModified && Math.abs(Date.now() - f.lastModified) < 5 * 60_000 ? Date.now() : f.lastModified || Date.now();
        const stamp = [title, `${fmtDate(todayLondon(at))} ${fmtTime(at)}`, labelOf(slot)].join(' · ');
        const blob = await preparePhoto(f, stamp);
        await savePhoto({ id: uid(), jobId: job.id, slot, takenAt: at, blob });
      }
      if (replace) await deletePhoto(replace);
      if (files.length > picked.length) toast(`Only ${picked.length} added: a job holds up to ${MAX_PHOTOS} photos.`);
    } catch {
      toast('Could not save that photo. Check the phone has space and try again.');
    } finally {
      setBusy(false);
    }
  };

  const saveAll = async () => {
    const files = ordered(list).map((p, i) => new File([p.blob], fileName(job.ref || `job-${no}`, i + 1, labelOf(p.slot)), { type: 'image/jpeg' }));
    if (!files.length) return;
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files, title: `Photos ${title}` });
      } catch {
        /* closed the share sheet */
      }
      return;
    }
    // No share sheet (most computers): download them one by one.
    for (const f of files) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
  };

  const shown = viewing ? list.find((p) => p.id === viewing) : undefined;

  return (
    <dialog ref={dialog} className="full-dialog photos-dialog" onClose={onClose} onCancel={onClose} aria-labelledby="photos-title">
      <div className="dialog-head">
        <h2 id="photos-title">{title}</h2>
        <button type="button" className="icon-btn" onClick={() => dialog.current?.close()} aria-label="Close">
          <Icon name="x" />
        </button>
      </div>
      <div className="dialog-scroll">
        {next ? (
          <button type="button" className="photo-next" onClick={() => take(next.id)} disabled={busy || full}>
            <i>
              <Icon name="camera" size={22} />
            </i>
            <span>
              <b>{busy ? 'Saving…' : `Next: ${next.label}`}</b>
              <small>Tap to open the camera</small>
            </span>
          </button>
        ) : (
          <p className="photo-all-done">
            <Icon name="check" size={16} /> All {NEEDED.length} guided shots taken
          </p>
        )}
        {SHOT_GROUPS.map((g) => (
          <section key={g} className="photo-group">
            <h3>{g}</h3>
            <ul className="photo-grid">
              {SHOTS.filter((s) => s.group === g).map((s) => {
                const p = list.find((x) => x.slot === s.id);
                return (
                  <li key={s.id}>
                    {p ? (
                      <button type="button" className="photo-slot done" onClick={() => setViewing(p.id)} aria-label={`${s.label}: taken. Open it`}>
                        <img src={urls.get(p.id)} alt="" />
                        <span>{s.label}</span>
                      </button>
                    ) : (
                      <button type="button" className="photo-slot" onClick={() => take(s.id)} disabled={busy} aria-label={`Take ${s.label}`}>
                        <span>{s.label}</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <section className="photo-group">
          <h3>Damage and other photos · {list.filter((p) => p.slot === 'extra').length}</h3>
          <ul className="photo-grid">
            {list
              .filter((p) => p.slot === 'extra')
              .map((p, i) => (
                <li key={p.id}>
                  <button type="button" className="photo-slot done" onClick={() => setViewing(p.id)} aria-label={`Extra photo ${i + 1}${p.note ? `: ${p.note}` : ''}. Open it`}>
                    <img src={urls.get(p.id)} alt="" />
                    <span>{p.note || `Extra ${i + 1}`}</span>
                  </button>
                </li>
              ))}
            <li>
              <button type="button" className="photo-slot add" onClick={() => take('extra')} disabled={busy || full} aria-label="Take a photo of damage or anything else" title="Damage or anything else">
                <Icon name="camera" size={18} />
                <span>Add</span>
              </button>
            </li>
          </ul>
        </section>
        <p className="hint">
          {list.length} of {MAX_PHOTOS} photos. They are kept on this phone only. Save all to put them in Photos or Files, named by job number in walkaround order.
        </p>
      </div>
      <div className="dialog-foot">
        <button type="button" className="btn soft" onClick={() => library.current?.click()} disabled={busy || full}>
          Add from library
        </button>
        <button type="button" className="btn dark" onClick={saveAll} disabled={!list.length}>
          <Icon name="share" size={17} /> Save all
        </button>
      </div>
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        data-testid="photo-camera"
        onChange={(e) => {
          const t = target.current;
          add(e.target.files, () => t?.slot ?? 'extra', t?.replace);
          e.target.value = '';
        }}
      />
      <input
        ref={library}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-testid="photo-library"
        onChange={(e) => {
          add(e.target.files, () => 'extra');
          e.target.value = '';
        }}
      />
      {shown && (
        <PhotoView
          photo={shown}
          url={urls.get(shown.id)!}
          title={title}
          index={ordered(list).findIndex((p) => p.id === shown.id) + 1}
          total={list.length}
          onClose={() => setViewing(null)}
          onRetake={() => {
            setViewing(null);
            take(shown.slot, shown);
          }}
          onDelete={async () => {
            setViewing(null);
            await deletePhoto(shown);
          }}
        />
      )}
    </dialog>
  );
}

function PhotoView({ photo, url, title, index, total, onClose, onRetake, onDelete }: { photo: Photo; url: string; title: string; index: number; total: number; onClose: () => void; onRetake: () => void; onDelete: () => void }) {
  const [note, setNote] = useState(photo.note ?? '');
  const keep = () => note.trim() !== (photo.note ?? '') && savePhoto({ ...photo, note: note.trim() || undefined });
  return (
    <div className="photo-view" role="dialog" aria-modal="true" aria-label={labelOf(photo.slot)}>
      <div className="dialog-head">
        <h2>{labelOf(photo.slot)}</h2>
        <button
          type="button"
          className="icon-btn"
          onClick={() => {
            keep();
            onClose();
          }}
          aria-label="Back to all photos"
        >
          <Icon name="x" />
        </button>
      </div>
      <div className="photo-big">
        <img src={url} alt={`${labelOf(photo.slot)}, ${title}`} />
        <span className="num">
          {index} of {total}
        </span>
      </div>
      <label className="photo-note">
        <span>Note (optional)</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} onBlur={keep} placeholder="e.g. Scuff on rear bumper" />
      </label>
      <div className="photo-acts">
        <button type="button" className="btn ghost" onClick={onRetake}>
          Retake
        </button>
        <button
          type="button"
          className="btn ghost danger"
          onClick={() => {
            if (confirm('Delete this photo?')) onDelete();
          }}
        >
          Delete
        </button>
      </div>
      <p className="hint">
        Taken {fmtDate(todayLondon(photo.takenAt))} at {fmtTime(photo.takenAt)}
      </p>
    </div>
  );
}
