import './sign.css';
import title from './title.webp';

/** Cuts lettering into a board: worn paint, a shadowed upper edge and a lit lower lip. Used by `.cut`. */
const ROUTER = `
  <svg class="sign-router" width="0" height="0" aria-hidden="true"><filter id="routed" x="-3%" y="-15%" width="106%" height="130%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="0.035 0.7" numOctaves="2" seed="11"/>
    <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -5 0 0 0 4.5"/>
    <feComposite in="SourceGraphic" operator="in" result="paint"/>
    <feOffset in="SourceAlpha" dx="0.8" dy="1"/><feGaussianBlur stdDeviation="0.4" result="sunk"/>
    <feFlood flood-color="#2a1402" flood-opacity="0.7"/><feComposite in2="SourceAlpha" operator="in"/><feComposite in2="sunk" operator="out" result="shade"/>
    <feOffset in="SourceAlpha" dx="-0.8" dy="-0.9" result="up"/><feFlood flood-color="#120802" flood-opacity="0.8"/><feComposite in2="up" operator="in" result="rim"/>
    <feOffset in="SourceAlpha" dx="0.8" dy="0.9" result="down"/><feFlood flood-color="#d3a06c" flood-opacity="0.5"/><feComposite in2="down" operator="in" result="lip"/>
    <feFlood flood-color="#2b170a"/><feComposite in2="SourceAlpha" operator="in" result="wood"/>
    <feMerge><feMergeNode in="rim"/><feMergeNode in="lip"/><feMergeNode in="wood"/><feMergeNode in="paint"/><feMergeNode in="shade"/></feMerge>
  </filter></svg>`;

/** The park sign that heads the title and pause screens. Carved by art/sign.py. */
export const SIGN_HEAD = `${ROUTER}<h1 class="sign-head"><img src="${title}" width="1200" height="440" draggable="false" alt="Riparion. A field naturalist’s year in the north woods"></h1>`;