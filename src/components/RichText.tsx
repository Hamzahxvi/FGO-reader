import React from 'react';
import type { TextSpan } from '../types';

interface RichTextProps {
  spans: TextSpan[];
  visibleChars?: number;
}

export const RichText: React.FC<RichTextProps> = ({ spans, visibleChars }) => {
  let remaining = visibleChars ?? Number.POSITIVE_INFINITY;

  return (
    <>
      {spans.map((span, idx) => {
        if (remaining <= 0) return null;

        if (span.isBreak) {
          remaining -= 1;
          return <br key={idx} />;
        }

        const slice =
          remaining >= span.text.length ? span.text : span.text.slice(0, remaining);
        remaining -= slice.length;

        if (span.ruby) {
          return (
            <ruby key={idx} style={span.color ? { color: span.color } : undefined}>
              {slice}
              <rt style={{ fontSize: '0.62em', opacity: 0.8 }}>{span.ruby}</rt>
            </ruby>
          );
        }

        return (
          <span key={idx} style={span.color ? { color: span.color } : undefined}>
            {slice}
          </span>
        );
      })}
    </>
  );
};
