import React, { Fragment } from 'react';
import {
  OnlineVisitorsConfig,
  buildVisitorsBannerSegments,
} from '../data/upgradeDefaults';

const ROLLING_DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export function RollingCounterDigits({ value }: { value: number }) {
  const formatted = Math.max(0, Math.round(value)).toLocaleString();
  return (
    <span className="visitors-rolling-number">
      <span className="sr-only">{formatted}</span>
      {Array.from(formatted).map((char, idx) => {
        const parsed = Number(char);
        const isDigit = char >= '0' && char <= '9' && Number.isInteger(parsed);
        if (!isDigit) {
          return (
            <span key={`sep-${idx}`} className="visitors-digit-static" aria-hidden="true">
              {char}
            </span>
          );
        }
        return (
          <span
            key={`pos-${formatted.length - idx}`}
            className="visitors-digit-window"
            aria-hidden="true"
          >
            <span
              className="visitors-digit-reel"
              style={{ transform: `translate3d(0, -${parsed * 10}%, 0)` }}
            >
              {ROLLING_DIGITS.map((digit) => (
                <span key={digit} className="visitors-digit-cell">
                  {digit}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

export const VisitorsBannerCopy: React.FC<{
  config: OnlineVisitorsConfig;
  count: number;
  className?: string;
}> = ({ config, count, className = '' }) => {
  const { segments, fullText } = buildVisitorsBannerSegments(config, count);
  return (
    <span
      className={`visitors-banner-copy text-center leading-tight ${className}`}
      aria-label={fullText}
    >
      {segments.map((seg, idx) => (
        <Fragment key={`vb-${idx}`}>
          {seg.kind === 'counter' ? (
            <RollingCounterDigits value={seg.value} />
          ) : (
            <span className="whitespace-pre-wrap">{seg.value}</span>
          )}
        </Fragment>
      ))}
    </span>
  );
};
