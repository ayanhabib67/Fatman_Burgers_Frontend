import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { hrClient } from '@/shared/api/hrClient';
import { toast } from '@/shared/components/Toast';
import { initials } from '@/shared/components/ui';
import { offWeekdays } from '@/modules/hr/lib/attendance';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const blank = {
  name: '',
  employeeNumber: '',
  zkUserPin: '',
  dutyStart: '',
  dutyEnd: '',
  daysOff: [0],
  photoUrl: '',
  designation: '',
  departmentId: '',
  phone: '',
  cnic: '',
  joiningDate: '',
  dateOfBirth: '',
  workEmail: '',
  portalPassword: '',
  hrRole: 'employee',
  leaveEntitlement: '',
  leaveRemaining: '',
  status: 'active',
};

function Field({ label, hint, className = '', children }) {
  return (
    <label className={`block ${className}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

function readImageAsDataUrl(file, maxSize = 480) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('That file is not a photo'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function EmployeeFormPage() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const fileRef = useRef(null);
  const [form, setForm] = useState(blank);
  const [original, setOriginal] = useState(null);
  const [nextId, setNextId] = useState('');
  const [departments, setDepartments] = useState([]);
  const [more, setMore] = useState(false);
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(isNew);

  useEffect(() => {
    hrClient
      .get('/departments?activeOnly=true')
      .then((res) => setDepartments(res.data || []))
      .catch(() => {});
    if (isNew) {
      hrClient
        .get('/employees/next-number')
        .then((res) => setNextId(res.data?.preview || ''))
        .catch(() => {});
    }
  }, [isNew]);

  useEffect(() => {
    if (isNew) return;
    hrClient
      .get(`/employees/${id}`)
      .then((res) => {
        const e = res.data;
        setOriginal(e);
        setForm({
          ...blank,
          name: e.displayName || '',
          employeeNumber: e.employeeNumber || '',
          zkUserPin: e.zkUserPin && e.zkUserPin !== e.employeeNumber ? e.zkUserPin : '',
          dutyStart: (e.dutyStart || '').slice(0, 5),
          dutyEnd: (e.dutyEnd || '').slice(0, 5),
          daysOff: offWeekdays(e),
          photoUrl: e.photoUrl || '',
          designation: e.designation || '',
          departmentId: e.department?._id || e.department || '',
          phone: e.phone || '',
          cnic: e.cnic || '',
          joiningDate: e.joiningDate || '',
          dateOfBirth: e.dateOfBirth || '',
          workEmail: e.workEmail || '',
          hrRole: e.hrRole || 'employee',
          leaveEntitlement: e.leaveEntitlement ?? '',
          leaveRemaining: e.leaveRemaining ?? '',
          status: e.status || 'active',
        });
        setReady(true);
      })
      .catch((err) => toast(err.message, 'error'));
  }, [id, isNew]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const toggleDay = (wd) =>
    setForm((f) => ({
      ...f,
      daysOff: f.daysOff.includes(wd) ? f.daysOff.filter((d) => d !== wd) : [...f.daysOff, wd],
    }));

  const onPhotoPick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast('Please choose a photo', 'error');
    if (file.size > 8 * 1024 * 1024) return toast('Photo is too big (8 MB max)', 'error');
    try {
      set('photoUrl', await readImageAsDataUrl(file));
    } catch (err) {
      toast(err.message, 'error');
    }
    return undefined;
  };

  const openHistory = async () => {
    if (history) return setHistory(null);
    try {
      const res = await hrClient.get(`/employees/${id}/audit`);
      setHistory(res.data || []);
    } catch (err) {
      toast(err.message, 'error');
    }
    return undefined;
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    const name = form.name.trim().replace(/\s+/g, ' ');
    if (!name) return toast('Enter a name', 'error');
    if (Boolean(form.dutyStart) !== Boolean(form.dutyEnd)) {
      return toast('Give both duty times, or leave both empty', 'error');
    }

    // Keep any custom day times from before; just set which days are off.
    const oldRoster = original?.weeklyRoster || [];
    const weeklyRoster = DAYS.map((_, wd) => {
      const old = oldRoster.find((r) => Number(r.weekday) === wd) || {};
      return {
        weekday: wd,
        off: form.daysOff.includes(wd),
        start: old.start || null,
        end: old.end || null,
      };
    });

    const num = (v) => (v === '' || v == null ? undefined : Number(v));
    const payload = {
      displayName: name,
      zkUserPin: form.zkUserPin.trim(),
      dutyStart: form.dutyStart || undefined,
      dutyEnd: form.dutyEnd || undefined,
      weeklyRoster,
      photoUrl: form.photoUrl,
      designation: form.designation.trim(),
      departmentId: form.departmentId,
      phone: form.phone.trim(),
      cnic: form.cnic.trim(),
      joiningDate: form.joiningDate || null,
      dateOfBirth: form.dateOfBirth || null,
      workEmail: form.workEmail.trim(),
      hrRole: form.hrRole,
      leaveEntitlement: num(form.leaveEntitlement),
      leaveRemaining: num(form.leaveRemaining),
    };
    if (form.portalPassword) payload.portalPassword = form.portalPassword;

    setBusy(true);
    try {
      if (isNew) {
        payload.employeeNumber = form.employeeNumber.trim();
        await hrClient.post('/employees', payload);
        toast(`${name} added`);
      } else {
        await hrClient.patch(`/employees/${id}`, payload);
        if (original && form.status !== original.status) {
          await hrClient.post(`/employees/${id}/${form.status === 'active' ? 'activate' : 'deactivate'}`);
        }
        toast(`${name} saved`);
      }
      navigate('/hr/directory');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  if (!ready) {
    return (
      <section className="stack">
        <div className="skeleton h-14 w-72" />
        <div className="skeleton h-[420px] max-w-[860px]" />
      </section>
    );
  }

  return (
    <section className="stack">
      <div className="page-head animate-fade-in">
        <div>
          <h2>{isNew ? 'Add staff' : 'Edit staff'}</h2>
          <p>{isNew ? 'Only the name is needed. Fill the rest now or later.' : `#${form.employeeNumber}`}</p>
        </div>
        <Link to="/hr/directory" className="btn-ghost">
          ← Back
        </Link>
      </div>

      <form onSubmit={onSubmit} className="grid gap-[18px]">
        <div className="form-card rise" style={{ '--i': 1 }}>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              className="photo-pick"
              onClick={() => fileRef.current?.click()}
              title={form.photoUrl ? 'Change photo' : 'Add photo'}
              aria-label={form.photoUrl ? 'Change photo' : 'Add photo'}
            >
              {form.photoUrl ? <img src={form.photoUrl} alt="" /> : form.name ? initials(form.name) : '+'}
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPhotoPick} />
            <div className="min-w-[240px] flex-1">
              <Field label="Name">
                <input
                  className="field-input name-input"
                  value={form.name}
                  onChange={(e) => set('name', e.target.value)}
                  placeholder="e.g. Ali Raza"
                  autoFocus={isNew}
                  required
                />
              </Field>
              {form.photoUrl ? (
                <button
                  type="button"
                  className="mt-2 text-sm font-bold text-[var(--ketchup-deep)] hover:underline"
                  onClick={() => set('photoUrl', '')}
                >
                  Remove photo
                </button>
              ) : null}
            </div>
          </div>

          <div className="form-grid mt-6">
            <Field label="Employee ID" hint={isNew ? 'Leave empty and we pick the next one.' : 'The ID cannot change.'}>
              <input
                className="field-input"
                value={form.employeeNumber}
                onChange={(e) => set('employeeNumber', e.target.value)}
                placeholder={nextId ? `Next: ${nextId}` : 'e.g. 1094'}
                disabled={!isNew}
              />
            </Field>
            <Field label="Gate machine ID" hint="Leave empty if it is the same as the Employee ID.">
              <input
                className="field-input"
                value={form.zkUserPin}
                onChange={(e) => set('zkUserPin', e.target.value)}
                placeholder="Same as Employee ID"
                inputMode="numeric"
              />
            </Field>

            <div className="wide">
              <span className="field-label">Duty time</span>
              <div className="time-pair">
                <input
                  type="time"
                  className="field-input"
                  value={form.dutyStart}
                  onChange={(e) => set('dutyStart', e.target.value)}
                  aria-label="Duty starts"
                />
                <i>to</i>
                <input
                  type="time"
                  className="field-input"
                  value={form.dutyEnd}
                  onChange={(e) => set('dutyEnd', e.target.value)}
                  aria-label="Duty ends"
                />
              </div>
              <span className="field-hint">Empty means the usual shift, 9:00 AM to 5:00 PM.</span>
            </div>

            <div className="wide">
              <span className="field-label">Weekly day off</span>
              <div className="day-chips">
                {DAYS.map((d, wd) => (
                  <button
                    key={d}
                    type="button"
                    className={form.daysOff.includes(wd) ? 'on' : ''}
                    onClick={() => toggleDay(wd)}
                    aria-pressed={form.daysOff.includes(wd)}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <span className="field-hint">Tap the days this person does not work.</span>
            </div>
          </div>
        </div>

        <div className="rise max-w-[860px]" style={{ '--i': 2 }}>
          <button
            type="button"
            className="more-toggle"
            aria-expanded={more}
            onClick={() => setMore((v) => !v)}
          >
            <div className="text-left">
              More details <span className="ml-2">job, phone, joining date, portal sign-in, leave</span>
            </div>
            <b aria-hidden>＋</b>
          </button>
        </div>

        {more ? (
          <div className="form-card reveal">
            <div className="form-grid">
              <Field label="Job title">
                <input
                  className="field-input"
                  value={form.designation}
                  onChange={(e) => set('designation', e.target.value)}
                  placeholder="e.g. Cook, Waiter, Rider"
                />
              </Field>
              <Field label="Department">
                <select
                  className="field-input"
                  value={form.departmentId}
                  onChange={(e) => set('departmentId', e.target.value)}
                >
                  <option value="">None</option>
                  {departments.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Phone">
                <input
                  className="field-input"
                  value={form.phone}
                  onChange={(e) => set('phone', e.target.value)}
                  inputMode="tel"
                  placeholder="03xx xxxxxxx"
                />
              </Field>
              <Field label="CNIC">
                <input
                  className="field-input"
                  value={form.cnic}
                  onChange={(e) => set('cnic', e.target.value)}
                  placeholder="xxxxx-xxxxxxx-x"
                />
              </Field>
              <Field label="Joining date">
                <input
                  type="date"
                  className="field-input"
                  value={form.joiningDate}
                  onChange={(e) => set('joiningDate', e.target.value)}
                />
              </Field>
              <Field label="Date of birth">
                <input
                  type="date"
                  className="field-input"
                  value={form.dateOfBirth}
                  onChange={(e) => set('dateOfBirth', e.target.value)}
                />
              </Field>
              <Field label="Leave days per year">
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  className="field-input"
                  value={form.leaveEntitlement}
                  onChange={(e) => set('leaveEntitlement', e.target.value)}
                  placeholder="30"
                />
              </Field>
              <Field label="Leave days left">
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  className="field-input"
                  value={form.leaveRemaining}
                  onChange={(e) => set('leaveRemaining', e.target.value)}
                  placeholder="Same as per year"
                />
              </Field>

              <div className="wide mt-2 border-t border-[var(--line)] pt-5">
                <p className="section-h">HR portal sign-in (only if this person needs it)</p>
              </div>
              <Field label="Email">
                <input
                  type="email"
                  className="field-input"
                  value={form.workEmail}
                  onChange={(e) => set('workEmail', e.target.value)}
                  autoComplete="off"
                  placeholder="name@fatman.local"
                />
              </Field>
              <Field label={isNew ? 'Password' : 'New password'} hint={isNew ? '' : 'Leave empty to keep the old one.'}>
                <input
                  type="password"
                  className="field-input"
                  value={form.portalPassword}
                  onChange={(e) => set('portalPassword', e.target.value)}
                  autoComplete="new-password"
                />
              </Field>
              <Field label="Access">
                <div className="chips">
                  {[
                    ['employee', 'Staff'],
                    ['admin', 'HR admin'],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={form.hrRole === key ? 'on' : ''}
                      onClick={() => set('hrRole', key)}
                    >
                      {label}
                    </button>
                  ))}
                  {form.hrRole === 'pos' ? (
                    <button type="button" className="on">
                      Till only
                    </button>
                  ) : null}
                </div>
              </Field>
              {!isNew ? (
                <Field label="Working here">
                  <button
                    type="button"
                    className="flex items-center gap-3 font-bold"
                    onClick={() => set('status', form.status === 'active' ? 'inactive' : 'active')}
                    aria-pressed={form.status === 'active'}
                  >
                    <span className={`switch${form.status === 'active' ? ' on' : ''}`} />
                    {form.status === 'active' ? 'Active' : 'Inactive'}
                  </button>
                </Field>
              ) : null}
            </div>

            {!isNew ? (
              <div className="mt-6 border-t border-[var(--line)] pt-5">
                <button type="button" className="btn-ghost" onClick={openHistory}>
                  {history ? 'Hide history' : 'Show change history'}
                </button>
                {history ? (
                  <ul className="mt-3 grid gap-2">
                    {history.length === 0 ? <li className="text-[var(--color-muted)]">No changes yet.</li> : null}
                    {history.map((row) => (
                      <li key={row._id} className="rounded-2xl bg-[#f8f4e8] px-4 py-3 text-sm">
                        <p className="font-bold">{row.summary}</p>
                        <p className="text-xs text-[var(--color-muted)]">
                          {row.actorName} · {new Date(row.createdAt).toLocaleString()}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="save-bar">
          <p>{form.name.trim() ? `Saving ${form.name.trim()}` : 'Type a name to save'}</p>
          <div className="flex gap-2">
            <Link to="/hr/directory" className="btn-ghost">
              Cancel
            </Link>
            <button type="submit" disabled={busy || !form.name.trim()} className="btn-gold">
              {busy ? 'Saving…' : isNew ? 'Add staff' : 'Save'}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
