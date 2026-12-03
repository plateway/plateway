import type { JSX } from 'react';
import { useStore } from '../store';

/*
 * Transport icons from Material Symbols (Rounded, filled) by Google,
 * Apache License 2.0: https://github.com/google/material-design-icons
 * Drawn in a 960-unit box whose top is y = -960.
 */
const ICON = {
  walk: 'M419-378 345-63q-2 11-10.33 17t-19.19 6Q301-40 291.5-51T285-76l109-550-101 43v103q0 12.75-8.68 21.37-8.67 8.63-21.5 8.63-12.82 0-21.82-8.91-9-8.92-9-22.09v-122q0-9.33 4.88-16.72 4.87-7.39 13.12-11.28l174.29-73.22Q438-710 453.5-711.5T484-710q17 3 29.5 10.87Q526-691.25 534-679l42 66q16 24 35.5 43t42.5 33q17 10 34.5 16t36.5 9q12.11 2.25 20.05 10.87 7.95 8.63 7.95 21.38 0 12.75-8.78 21.25T723-452q-59-7-105.5-35.5T533-568l-38 152 82 74q5 4.55 7.5 10.24T587-320v250q0 12.75-8.68 21.37-8.67 8.63-21.5 8.63-12.82 0-21.32-8.63Q527-57.25 527-70v-210l-108-98Zm69.5-397.42q-21.5-21.42-21.5-51.5t21.42-51.58q21.42-21.5 51.5-21.5t51.58 21.42q21.5 21.42 21.5 51.5t-21.42 51.58q-21.42 21.5-51.5 21.5t-51.58-21.42Z',
  bus: 'M302-202v39q0 17.92-12.56 30.46T258.94-120q-17.94 0-30.44-12.54T216-163v-68q-29-16-42.5-46T160-341v-397q0-73.66 76.5-107.83T481-880q166 0 242.5 34T800-738v397q0 34-13.5 64T744-231v68q0 17.92-12.56 30.46T700.94-120q-17.94 0-30.44-12.54T658-163v-39H302Zm-82-329h520v-173H220v173Zm145 202.94q16-16.06 16-39T364.94-406q-16.06-16-39-16T287-405.94q-16 16.06-16 39T287.06-328q16.06 16 39 16T365-328.06Zm308 0q16-16.06 16-39T672.94-406q-16.06-16-39-16T595-405.94q-16 16.06-16 39T595.06-328q16.06 16 39 16T673-328.06Z',
  train: 'M160-340v-380q0-41 19-71.5t58.5-50q39.5-19.5 100-29T480-880q86 0 146.5 9t99 28.5Q764-823 782-793t18 73v380q0 59-40.5 99.5T660-200l26 26q15 15 7 34.5T663-120q-6 0-11.5-2t-10.5-7l-71-71H390l-71 71q-5 5-10.5 7t-11.5 2q-21 0-29.5-19.5T274-174l26-26q-59 0-99.5-40.5T160-340Zm60-205h234v-155H220v155Zm294 0h226v-155H514v155ZM374-331q16-16 16-39t-16-39q-16-16-39-16t-39 16q-16 16-16 39t16 39q16 16 39 16t39-16Zm290 0q16-16 16-39t-16-39q-16-16-39-16t-39 16q-16 16-16 39t16 39q16 16 39 16t39-16Z',
  car: 'M200-204v44q0 16.67-11.74 28.33Q176.53-120 159.76-120q-16.76 0-28.26-11.67Q120-143.33 120-160v-304q0-4.67.5-9.33.5-4.67 2.5-9.67l78-236q6-19 21.75-30T258-760h444q19.5 0 35.25 11T759-719l78 236q2 5 2.5 9.67.5 4.66.5 9.33v304q0 16.67-11.74 28.33Q816.53-120 799.76-120 783-120 771-131.96T759-161v-43H200Zm3-330h554l-55-166H258l-55 166Zm82.76 220q23.24 0 38.74-15.75Q340-345.5 340-368q0-23.33-15.75-39.67Q308.5-424 286-424q-23.33 0-39.67 16.26Q230-391.47 230-368.24q0 23.24 16.26 38.74 16.27 15.5 39.5 15.5ZM675-314q23.33 0 39.67-15.75Q731-345.5 731-368q0-23.33-16.26-39.67Q698.47-424 675.24-424q-23.24 0-38.74 16.26-15.5 16.27-15.5 39.5 0 23.24 15.75 38.74Q652.5-314 675-314Z',
};

const Badge = ({ cls, icon }: { cls: string; icon: keyof typeof ICON }) => (
  <g className={`badge ${cls}`}>
    <circle r="13.5" />
    <path transform="translate(-9.5,9.5) scale(0.019792)" d={ICON[icon]} />
  </g>
);

const Stops = () => (
  <>
    <line className="track" x1="12" y1="26" x2="148" y2="26" />
    <circle className="stop" cx="12" cy="26" r="3" />
    <circle className="stop s1" cx="57" cy="26" r="3" />
    <circle className="stop s2" cx="102" cy="26" r="3" />
    <circle className="stop s3" cx="148" cy="26" r="3" />
  </>
);

const COPY = {
  solo: ['Checking buses and trains', 'Timing each change', 'Picking the best order'],
  lift: ['Measuring the roads', 'Timing each drop-off', 'Picking the best order'],
};

/** Shown in a "how are you getting between jobs" tile while that day is being worked out. */
export function Seeking({ kind }: { kind: 'solo' | 'lift' }): JSX.Element {
  const icons = useStore((s) => s.searchIcons);
  return (
    <span className={`seek ${kind}`}>
      {icons && <svg className="scene" viewBox="0 0 160 44" aria-hidden="true">
        {kind === 'solo' ? (
          <>
            <Stops />
            <line className="done d1" x1="12" y1="26" x2="57" y2="26" />
            <line className="done d2" x1="57" y1="26" x2="102" y2="26" />
            <line className="done d3" x1="102" y1="26" x2="148" y2="26" />
            <Badge cls="walk" icon="walk" />
            <Badge cls="bus" icon="bus" />
            <Badge cls="train" icon="train" />
          </>
        ) : (
          <>
            <Stops />
            <line className="done dl" x1="12" y1="26" x2="148" y2="26" />
            <Badge cls="car" icon="car" />
          </>
        )}
      </svg>}
      <b>Finding your best route</b>
      <span className="msgs" aria-hidden="true">
        {COPY[kind].map((m) => (
          <span key={m}>{m}</span>
        ))}
      </span>
    </span>
  );
}
