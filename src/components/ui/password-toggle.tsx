'use client';

import { useState, type ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/**
 * Adds a show/hide eye to a password field. The field itself stays the
 * caller's own (plain <input> or the ui Input, with its own classes):
 *
 *   <PasswordToggle>{(type) => <input type={type} className="... pe-11" />}</PasswordToggle>
 *
 * The eye sits at the end side (left in Hebrew), so give the input `pe-11`.
 */
export function PasswordToggle({ children, className = '' }: { children: (type: 'text' | 'password') => ReactNode; className?: string }) {
  const [visible, setVisible] = useState(false);
  const label = visible ? 'הסתרת הסיסמה' : 'הצגת הסיסמה';
  return (
    <div className={`relative ${className}`}>
      {children(visible ? 'text' : 'password')}
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={label}
        aria-pressed={visible}
        title={label}
        className="absolute inset-y-0 end-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
      >
        {visible ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
}
