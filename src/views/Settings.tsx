import { useState } from 'react';
import { APP_NAME } from '../brand';
import { Icon, Segmented, StartField, Toggle } from '../components/bits';
import type { Places } from '../hooks';
import { normPostcode } from '../lib/postcodes';
import { openAbout } from '../components/About';
import { money, PAY_WEEK, weeklyDeductions } from '../lib/pay';
import { useStore, type ActionLayout, type CardButtons } from '../store';
import { BackupBox, RatesDialog } from './History';
import { ROLE_NAME } from './RoleChooser';

const LAYOUTS: { id: ActionLayout; label: string; note: string }[] = [
  { id: 'strip', label: 'In a strip', note: 'Side by side above the tabs. They never cover a job.' },
  { id: 'float', label: 'Floating', note: 'Stacked in the bottom right corner.' },
  { id: 'shrink', label: 'Floating, small while scrolling', note: 'Stacked in the corner, and shrink to round icons while you scroll.' },
];

const CARD_BUTTONS: { id: CardButtons; label: string }[] = [
  { id: 'text', label: 'Text' },
  { id: 'icons', label: 'Icons' },
];

const AT_COLLECTION = ['15', '20', '25', '30'].map((id) => ({ id, label: `${id} min` }));
const AT_DELIVERY = ['5', '10', '15'].map((id) => ({ id, label: `${id} min` }));

const WALKS = [
  { id: '15', label: '15 min' },
  { id: '30', label: '30 min' },
  { id: '45', label: '45 min' },
  { id: '60', label: '1 hr' },
];

export function Settings({ places }: { places: Places }) {
  const home = useStore((s) => s.driver.home);
  const start = useStore((s) => s.driver.start);
  const setDriver = useStore((s) => s.setDriver);
  const role = useStore((s) => s.role);
  const switchRole = useStore((s) => s.switchRole);
  const rates = useStore((s) => s.rates);
  const layout = useStore((s) => s.actionLayout);
  const setLayout = useStore((s) => s.setActionLayout);
  const cardButtons = useStore((s) => s.cardButtons);
  const setCardButtons = useStore((s) => s.setCardButtons);
  const searchIcons = useStore((s) => s.searchIcons);
  const setSearchIcons = useStore((s) => s.setSearchIcons);
  const maxWalkMin = useStore((s) => s.maxWalkMin);
  const setMaxWalkMin = useStore((s) => s.setMaxWalkMin);
  const handoverMin = useStore((s) => s.handoverMin);
  const setHandoverMin = useStore((s) => s.setHandoverMin);
  const deliverMin = useStore((s) => s.deliverMin);
  const setDeliverMin = useStore((s) => s.setDeliverMin);
  const [ratesOpen, setRatesOpen] = useState(false);
  const driver = role === 'driver';
  const day = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  return (
    <div className="pad settings">
      <section>
        <h2>You</h2>
        <div className="set-card">
          <div className="set-row">
            <span>
              Planning as
              <small>{ROLE_NAME[role]}</small>
            </span>
            <button type="button" className="link" onClick={switchRole}>
              Switch
            </button>
          </div>
        </div>
      </section>

      {driver && (
        <section>
          <h2>Home</h2>
          <div className="set-card set-pad">
            <StartField
              label="Home postcode"
              value={home}
              places={places}
              allowGps={false}
              onChange={(next) => {
                // Today's start follows home while it was empty or was the old home.
                const startPc = normPostcode(start.postcode);
                const followsHome = !start.place && (!startPc || startPc === normPostcode(home.postcode));
                setDriver(followsHome ? { home: next, start: { postcode: next.postcode, place: null } } : { home: next });
              }}
            />
            <p className="hint">Each day starts and finishes here. A car you took home last night is collected from here. You can still start somewhere else for a day on the Plan screen.</p>
          </div>
        </section>
      )}

      {driver && (
        <section>
          <h2>Pay</h2>
          <div className="set-card">
            <button type="button" className="set-row" onClick={() => setRatesOpen(true)}>
              <span>
                Rates
                <small className="num">
                  {money(rates.perMove)} a move · {Math.round(rates.perMileAfter * 1000) / 10}p a mile over {rates.includedMiles} · {money(rates.inspection)} inspection
                  {weeklyDeductions(rates) > 0 ? ` · ${money(weeklyDeductions(rates))}/wk fees` : ''}
                </small>
              </span>
              <Icon name="chev" size={16} />
            </button>
            <div className="set-row">
              <span>
                Pay week
                <small>
                  Jobs closed {day[(PAY_WEEK.cutoffDay + 1) % 7]} to {day[PAY_WEEK.cutoffDay]} are paid the {day[(PAY_WEEK.cutoffDay + PAY_WEEK.paidDaysAfter) % 7]} after. An aborted job without its VMO is paid a week later.
                </small>
              </span>
            </div>
          </div>
        </section>
      )}

      {driver && (
        <section>
          <h2>Job cards</h2>
          <div className="set-card set-pad walk-set">
            <span className="set-label">Inspection, address, toll, photos and done</span>
            <Segmented label="Job card buttons" wide options={CARD_BUTTONS} value={cardButtons} onChange={setCardButtons} />
            <p className="hint">{cardButtons === 'icons' ? 'Compact icon buttons along the bottom of each job card.' : 'Full text pills, Photos row and Mark as done bar.'}</p>
          </div>
        </section>
      )}

      <section>
        <h2>Plan screen buttons</h2>
        <fieldset className="set-card set-radios">
          <legend className="sr-only">Where Screenshots and See route sit</legend>
          {LAYOUTS.map((l) => (
            <label key={l.id} className="set-row">
              <span>
                {l.label}
                <small>{l.note}</small>
              </span>
              <input type="radio" name="action-layout" checked={layout === l.id} onChange={() => setLayout(l.id)} />
            </label>
          ))}
        </fieldset>
      </section>

      <section>
        <h2>Time at each stop</h2>
        <div className="set-card set-pad walk-set">
          <span className="set-label">At a collection, for the keys and the inspection</span>
          <Segmented label="Time at a collection" wide options={AT_COLLECTION} value={String(handoverMin)} onChange={(v) => setHandoverMin(Number(v))} />
          <span className="set-label">At a delivery, handing the car over</span>
          <Segmented label="Time at a delivery" wide options={AT_DELIVERY} value={String(deliverMin)} onChange={(v) => setDeliverMin(Number(v))} />
          <p className="hint">Added to every job in the plan, so Done by and the bus you can catch after each job allow for it.</p>
        </div>
      </section>

      {driver && (
        <section>
          <h2>Buses and trains</h2>
          <div className="set-card set-pad walk-set">
            <span id="walk-label" className="set-label">
              Longest walk to or from a stop
            </span>
            <Segmented label="Longest walk to or from a stop" wide options={WALKS} value={String(maxWalkMin)} onChange={(v) => setMaxWalkMin(Number(v))} />
            <p className="hint">Shorter walks first: a longer walk is only offered when nothing closer gets you there.</p>
          </div>
        </section>
      )}

      <section>
        <h2>Route search</h2>
        <div className="set-card set-pad">
          <Toggle checked={searchIcons} onChange={setSearchIcons}>
            Show moving bus, train and car icons while your route is worked out
          </Toggle>
        </div>
      </section>

      {driver && (
        <section>
          <h2>Your data</h2>
          <BackupBox />
        </section>
      )}

      <section>
        <h2>About</h2>
        <div className="set-card">
          <button type="button" className="set-row" onClick={openAbout}>
            <span>About {APP_NAME}, privacy and sources</span>
            <Icon name="chev" size={16} />
          </button>
        </div>
        <p className="hint">Version of {__BUILT__}. The app updates itself when you open it.</p>
      </section>
      <RatesDialog open={ratesOpen} onClose={() => setRatesOpen(false)} />
    </div>
  );
}
