'use client';

import type { ProductColorVariant } from '@/lib/static-products';

interface ColorVariantSelectorProps {
    colors: ProductColorVariant[];
    selectedColorId: string;
    onSelect: (color: ProductColorVariant) => void;
    locale: string;
}

/**
 * Accessible color swatch selector (radiogroup) for stocked product colorways.
 * Selected state uses both a ring/border outline, a checkmark indicator, and
 * the active color label in text so selection never relies on color alone.
 */
export default function ColorVariantSelector({
    colors,
    selectedColorId,
    onSelect,
    locale,
}: ColorVariantSelectorProps) {
    const isRTL = locale === 'ar';
    const selected = colors.find((c) => c.id === selectedColorId) || colors[0];
    const activeLabel = selected ? (isRTL ? selected.label.ar : selected.label.en) : '';

    return (
        <div className="w-full max-w-full mt-4">
            <div className="flex items-center gap-2 mb-2.5 text-sm">
                <span className="font-bold text-gray-700 dark:text-gray-300">
                    {isRTL ? 'اللون:' : 'Color:'}
                </span>
                <span className="font-semibold text-gray-900 dark:text-white">
                    {activeLabel}
                </span>
            </div>

            <div
                role="radiogroup"
                aria-label={isRTL ? 'اختر اللون' : 'Choose color'}
                className="flex flex-wrap gap-2.5"
            >
                {colors.map((color) => {
                    const isSelected = color.id === selected?.id;
                    const label = isRTL ? color.label.ar : color.label.en;
                    const isLight = color.hex.toLowerCase() === '#f3f4f6' || color.hex.toLowerCase() === '#ffffff';
                    const swatchStyle = color.secondaryHex
                        ? { background: `linear-gradient(135deg, ${color.hex} 50%, ${color.secondaryHex} 50%)` }
                        : { backgroundColor: color.hex };

                    return (
                        <button
                            key={color.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => onSelect(color)}
                            className={`
                                inline-flex items-center gap-2 min-h-[44px] px-3.5 py-2 rounded-xl border-2 text-sm font-semibold
                                transition-all duration-150 cursor-pointer
                                ${isSelected
                                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 ring-2 ring-blue-500/30 shadow-sm'
                                    : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200 hover:border-gray-400 dark:hover:border-gray-500'}
                            `}
                        >
                            <span
                                className={`relative w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center ${isLight || color.secondaryHex ? 'border border-gray-300 dark:border-gray-600' : 'border border-black/15'}`}
                                style={swatchStyle}
                                aria-hidden="true"
                            >
                                {isSelected && (
                                    <svg
                                        className={`w-3.5 h-3.5 ${isLight ? 'text-gray-900' : 'text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.65)]'}`}
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth={3}
                                    >
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                    </svg>
                                )}
                            </span>
                            <span className="whitespace-nowrap">{label}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
