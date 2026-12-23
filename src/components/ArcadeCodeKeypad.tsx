import React, { useCallback, useEffect } from 'react';
import { sanitizeRoomCode } from '../game/networkManager';
import { sound } from '../game/sound';

export interface ArcadeCodeKeypadProps {
  value: string;
  onChange: (nextCode: string) => void;
  onSubmit: (code: string) => void;
  disabled?: boolean;
  isConnecting?: boolean;
  statusNote?: string;
  isKeyboardActive?: boolean;
}

const DIGIT_SLOTS = [0, 1, 2, 3] as const;

const KEYPAD_ROWS: ReadonlyArray<
  ReadonlyArray<'1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'BACK' | '0' | 'OK'>
> = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['BACK', '0', 'OK'],
];

/**
 * Reusable pure-pixel CPS-2 4-digit numeric keypad (0–9).
 * Uses zero native HTML <input> elements so mobile OS keyboards never open or zoom the viewport.
 * Also listens to physical PC keyboard keys (0–9, Numpad 0–9, Backspace, Enter).
 */
export const ArcadeCodeKeypad: React.FC<ArcadeCodeKeypadProps> = ({
  value,
  onChange,
  onSubmit,
  disabled = false,
  isConnecting = false,
  statusNote,
  isKeyboardActive = true,
}) => {
  const cleanCode = sanitizeRoomCode(value);
  const isComplete = cleanCode.length === 4;
  const isBusy = disabled || isConnecting;

  const handleDigit = useCallback(
    (digitChar: string) => {
      if (isBusy) return;
      sound.unlock();
      if (cleanCode.length >= 4) {
        sound.selectLocked();
        return;
      }
      const next = sanitizeRoomCode(cleanCode + digitChar);
      sound.keypadDigit(Number(digitChar));
      onChange(next);
    },
    [cleanCode, isBusy, onChange]
  );

  const handleBackspace = useCallback(() => {
    if (isBusy) return;
    sound.unlock();
    if (cleanCode.length === 0) {
      sound.selectLocked();
      return;
    }
    sound.keypadBackspace();
    onChange(cleanCode.slice(0, -1));
  }, [cleanCode, isBusy, onChange]);

  const handleConfirm = useCallback(() => {
    if (isBusy) return;
    sound.unlock();
    if (cleanCode.length !== 4) {
      sound.selectLocked();
      return;
    }
    sound.keypadConfirm();
    onSubmit(cleanCode);
  }, [cleanCode, isBusy, onSubmit]);

  // Direct PC keyboard support: 0–9 (top row & Numpad), Backspace, Enter
  useEffect(() => {
    if (!isKeyboardActive || isBusy) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
        return;
      }

      if (e.code === 'Backspace' || e.code === 'Delete') {
        e.preventDefault();
        handleBackspace();
        return;
      }

      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        handleConfirm();
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackspace, handleConfirm, handleDigit, isBusy, isKeyboardActive]);

  return (
    <div className="w-full flex flex-col items-center gap-3.5 select-none">
      {/* 4 GIANT CPS-2 DIGIT BOXES ([ 4 ] [ 8 ] [ 2 ] [ 9 ]) */}
      <div
        role="group"
        aria-label="Código numérico da sala de 4 dígitos"
        className="flex items-center justify-center gap-4"
      >
        {DIGIT_SLOTS.map((slotIdx) => {
          const char = cleanCode[slotIdx] ?? '';
          const isFilled = char !== '';
          const isCurrentCursor = !isBusy && !isComplete && slotIdx === cleanCode.length;

          const boxClass = isComplete
            ? 'bg-[#082214] border-[#4ade80] shadow-[inset_3px_3px_0_#14532d,inset_-3px_-3px_0_#031009,4px_4px_0_#000]'
            : isCurrentCursor
              ? 'bg-[#0b1838] border-[#facc15] shadow-[inset_3px_3px_0_#1e3a8a,inset_-3px_-3px_0_#050a18,4px_4px_0_#000]'
              : isFilled
                ? 'bg-[#09132b] border-[#38bdf8] shadow-[inset_3px_3px_0_#162c5e,inset_-3px_-3px_0_#040814,4px_4px_0_#000]'
                : 'bg-[#040712] border-slate-600 shadow-[inset_3px_3px_0_#0d1428,inset_-3px_-3px_0_#02040a,4px_4px_0_#000]';

          return (
            <div
              key={slotIdx}
              className={`relative w-[124px] h-[82px] border-4 flex items-center justify-center ${boxClass}`}
            >
              {isFilled ? (
                <span
                  className={`font-arcade text-[42px] leading-none tabular-nums ${
                    isComplete ? 'text-[#fef08a]' : 'text-white'
                  }`}
                  style={{
                    textShadow: '3px 3px 0 #000, -2px -2px 0 #000',
                  }}
                >
                  {char}
                </span>
              ) : isCurrentCursor ? (
                <span
                  aria-hidden="true"
                  className="w-[44px] h-[7px] bg-[#facc15] mt-8 animate-arcade-blink shadow-[2px_2px_0_#000]"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="font-arcade text-[28px] leading-none text-slate-700"
                >
                  -
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* PHYSICAL PURE-PIXEL 3x4 NUMERIC KEYPAD */}
      <div className="w-[620px] max-w-full grid grid-cols-3 gap-2.5">
        {KEYPAD_ROWS.map((row) =>
          row.map((key) => {
            if (key === 'BACK') {
              const backDisabled = isBusy || cleanCode.length === 0;
              return (
                <button
                  key="BACK"
                  type="button"
                  tabIndex={-1}
                  disabled={backDisabled}
                  onClick={handleBackspace}
                  aria-label="Apagar último dígito"
                  style={{ touchAction: 'manipulation' }}
                  className={`h-[80px] border-[3px] font-arcade text-[26px] leading-none flex items-center justify-center transition-transform duration-75 cursor-pointer active:translate-x-[2px] active:translate-y-[2px] ${
                    backDisabled
                      ? 'bg-[#1a0a10] border-slate-700 text-slate-600 opacity-45 cursor-not-allowed shadow-[3px_3px_0_#000]'
                      : 'bg-[#45111d] border-[#f87171] text-[#fecaca] hover:bg-[#5c1626] hover:border-white shadow-[inset_3px_3px_0_#7f1d32,inset_-3px_-3px_0_#24070e,4px_4px_0_#000] active:shadow-[inset_2px_2px_0_#24070e,2px_2px_0_#000]'
                  }`}
                >
                  <span style={{ textShadow: '2px 2px 0 #000' }}>⌫</span>
                </button>
              );
            }

            if (key === 'OK') {
              const okReady = isComplete && !isBusy;
              return (
                <button
                  key="OK"
                  type="button"
                  tabIndex={-1}
                  disabled={!okReady}
                  onClick={handleConfirm}
                  aria-label="Confirmar código e conectar"
                  style={{ touchAction: 'manipulation' }}
                  className={`h-[80px] border-[3px] font-arcade text-[24px] leading-none tracking-wider flex items-center justify-center transition-transform duration-75 whitespace-nowrap ${
                    isConnecting
                      ? 'bg-[#14532d] border-[#86efac] text-[#fef08a] cursor-wait shadow-[inset_3px_3px_0_#166534,inset_-3px_-3px_0_#052e16,4px_4px_0_#000]'
                      : okReady
                        ? 'bg-[#22c55e] border-[#fef08a] text-black hover:bg-[#4ade80] hover:border-white cursor-pointer shadow-[inset_3px_3px_0_#86efac,inset_-3px_-3px_0_#15803d,4px_4px_0_#000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[inset_2px_2px_0_#15803d,2px_2px_0_#000]'
                        : 'bg-[#0e1526] border-slate-700 text-slate-500 opacity-40 cursor-not-allowed shadow-[3px_3px_0_#000]'
                  }`}
                >
                  <span className={isConnecting ? 'animate-arcade-blink' : ''}>
                    {isConnecting ? '...' : 'OK'}
                  </span>
                </button>
              );
            }

            return (
              <button
                key={key}
                type="button"
                tabIndex={-1}
                disabled={isBusy}
                onClick={() => handleDigit(key)}
                aria-label={`Dígito ${key}`}
                style={{ touchAction: 'manipulation' }}
                className="h-[80px] bg-[#121c38] hover:bg-[#1c2c56] border-[3px] border-slate-400 hover:border-[#facc15] text-white font-arcade text-[32px] leading-none tabular-nums flex items-center justify-center cursor-pointer transition-transform duration-75 shadow-[inset_3px_3px_0_#273b70,inset_-3px_-3px_0_#070c1a,4px_4px_0_#000] active:translate-x-[2px] active:translate-y-[2px] active:bg-[#233669] active:border-white active:shadow-[inset_2px_2px_0_#070c1a,2px_2px_0_#000] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <span style={{ textShadow: '3px 3px 0 #000' }}>{key}</span>
              </button>
            );
          })
        )}
      </div>

      {/* STATUS / TIP LINE */}
      {statusNote && (
        <div
          className={`font-arcade text-[10px] text-center arcade-text-shadow-sm ${
            isConnecting
              ? 'text-sky-300 animate-arcade-blink'
              : 'text-cyan-300'
          }`}
        >
          {statusNote}
        </div>
      )}
    </div>
  );
};
