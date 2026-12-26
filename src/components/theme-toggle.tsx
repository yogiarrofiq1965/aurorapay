"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import type { ThemePref } from "@/types";

interface ThemeToggleProps {
  onSelect?: (nextTheme: ThemePref) => void;
  compact?: boolean;
}

export function ThemeToggle({ onSelect, compact = false }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div className="h-9 w-28 rounded-full border border-slate-200/80 bg-white/50 dark:border-slate-700/60 dark:bg-slate-900/50" />
    );
  }

  const options: { value: ThemePref; label: string; icon: typeof Sun }[] = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
  ];

  const handleChange = (val: ThemePref) => {
    setTheme(val);
    onSelect?.(val);
  };

  return (
    <div
      role="group"
      aria-label="Pilih tema tampilan"
      className="inline-flex items-center gap-0.5 rounded-full border border-slate-200/80 bg-white/70 p-1 backdrop-blur dark:border-slate-700/70 dark:bg-slate-900/70"
    >
      {options.map(({ value, label, icon: Icon }) => {
        const active = theme === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => handleChange(value)}
            title={`Mode ${label}`}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition ${
              active
                ? "bg-gradient-to-r from-cyan-500/20 via-emerald-500/20 to-violet-500/20 text-slate-900 ring-1 ring-cyan-500/40 dark:text-white"
                : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {!compact && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
