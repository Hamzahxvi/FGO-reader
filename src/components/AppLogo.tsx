import React from 'react';

interface AppLogoProps {
  size?: number;
}

/**
 * Minimalist monochrome Chaldea celestial globe ring emblem.
 */
export const AppLogo: React.FC<AppLogoProps> = ({ size = 24 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    {/* Outer celestial meridian ring */}
    <circle cx="32" cy="32" r="24" stroke="currentColor" strokeWidth="2.4" opacity="0.92" />
    {/* Tilted ecliptic orbital ring */}
    <ellipse
      cx="32"
      cy="32"
      rx="26"
      ry="10.5"
      transform="rotate(-28 32 32)"
      stroke="currentColor"
      strokeWidth="2"
      opacity="0.72"
    />
    {/* Counter-tilted latitude ring */}
    <ellipse
      cx="32"
      cy="32"
      rx="10.5"
      ry="24"
      transform="rotate(20 32 32)"
      stroke="currentColor"
      strokeWidth="1.6"
      opacity="0.48"
    />
    {/* Inner core sphere */}
    <circle cx="32" cy="32" r="6.5" stroke="currentColor" strokeWidth="2.2" />
    <circle cx="32" cy="32" r="2.2" fill="currentColor" />
    {/* Cardinal star ticks */}
    <path
      d="M32 3V9M32 55V61M3 32H9M55 32H61"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      opacity="0.85"
    />
  </svg>
);
