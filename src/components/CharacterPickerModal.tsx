import React, { useMemo, useState } from 'react';
import { Check, Image as ImageIcon, Search, User, X } from 'lucide-react';
import type { ChapterMeta, HomeCharacter } from '../types';
import { TERMINAL_BACKGROUNDS } from '../lib/imageCache';
import { StoryCover } from './StoryCover';

interface CharacterPickerModalProps {
  servants: ChapterMeta[];
  selectedCharacter: HomeCharacter;
  selectedBackgroundId: string;
  onSelectCharacter: (char: HomeCharacter) => void;
  onSelectBackground: (bgId: string) => void;
  onClose: () => void;
}

const FEATURED_CHARACTERS: HomeCharacter[] = [
  {
    id: 'mash',
    name: 'Mash Kyrielight',
    figureId: 8001000,
    servantId: 800100,
    faceUrl: 'https://static.atlasacademy.io/JP/Faces/f_8001000.png',
    region: 'NA',
  },
  {
    id: 'mash-chaldea',
    name: 'Mash (Chaldea)',
    figureId: 98001000,
    faceUrl: 'https://static.atlasacademy.io/JP/Faces/f_8001000.png',
    region: 'NA',
  },
  {
    id: 'roman',
    name: 'Dr. Roman',
    figureId: 98003000,
    region: 'NA',
  },
  {
    id: 'olga',
    name: 'Olga Marie',
    figureId: 98005000,
    region: 'NA',
  },
  {
    id: 'davinci',
    name: 'Leonardo da Vinci',
    figureId: 5009000,
    servantId: 500900,
    faceUrl: 'https://static.atlasacademy.io/JP/Faces/f_5009000.png',
    region: 'JP',
  },
];

export const CharacterPickerModal: React.FC<CharacterPickerModalProps> = ({
  servants,
  selectedCharacter,
  selectedBackgroundId,
  onSelectCharacter,
  onSelectBackground,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [pickerTab, setPickerTab] = useState<'character' | 'background'>('character');

  const allCharacters = useMemo(() => {
    const seen = new Set<number>(FEATURED_CHARACTERS.map((c) => c.figureId));
    const list: HomeCharacter[] = [...FEATURED_CHARACTERS];
    for (const svt of servants) {
      if (!svt.servantId) continue;
      const figId = svt.servantId * 10;
      if (seen.has(figId)) continue;
      seen.add(figId);
      list.push({
        id: `svt-${svt.servantId}`,
        name: svt.name,
        figureId: figId,
        servantId: svt.servantId,
        faceUrl: svt.bannerUrl,
        region: 'JP',
      });
    }
    return list;
  }, [servants]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allCharacters;
    return allCharacters.filter((c) => c.name.toLowerCase().includes(q));
  }, [allCharacters, query]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card glass glass-text"
        style={{ maxWidth: 640 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h3>Terminal stage</h3>
            <div className="glass-pills-inline">
              <button
                className={`glass-pill-sm ${pickerTab === 'character' ? 'active' : ''}`}
                onClick={() => setPickerTab('character')}
              >
                <User size={12} /> Character
              </button>
              <button
                className={`glass-pill-sm ${pickerTab === 'background' ? 'active' : ''}`}
                onClick={() => setPickerTab('background')}
              >
                <ImageIcon size={12} /> Background
              </button>
            </div>
          </div>
          <button className="glass-icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {pickerTab === 'character' ? (
            <>
              <div className="glass-search-bar" style={{ width: '100%' }}>
                <Search size={14} color="rgba(255,255,255,0.55)" />
                <input
                  type="search"
                  placeholder="Search Servants & characters..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <div className="picker-char-grid">
                {filtered.map((ch) => {
                  const active = ch.figureId === selectedCharacter.figureId;
                  return (
                    <button
                      key={ch.id}
                      className={`picker-char-tile ${active ? 'active' : ''}`}
                      onClick={() => {
                        onSelectCharacter(ch);
                        onClose();
                      }}
                    >
                      <div className="picker-char-face">
                        <StoryCover
                          bannerUrl={ch.faceUrl}
                          alt={ch.name}
                          className="servant-face-img"
                          fallbackSize={22}
                        />
                        {active && (
                          <span className="picker-check">
                            <Check size={12} />
                          </span>
                        )}
                      </div>
                      <span className="picker-char-name">{ch.name}</span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="picker-bg-grid">
              {TERMINAL_BACKGROUNDS.map((bg) => {
                const active = bg.id === selectedBackgroundId;
                return (
                  <button
                    key={bg.id}
                    className={`picker-bg-card ${active ? 'active' : ''}`}
                    onClick={() => {
                      onSelectBackground(bg.id);
                      onClose();
                    }}
                  >
                    <StoryCover bannerUrl={bg.url} alt={bg.name} className="picker-bg-img" />
                    <div className="picker-bg-label">
                      <span>{bg.name}</span>
                      {active && <Check size={14} />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
