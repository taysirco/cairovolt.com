'use client';

import { useEffect, useRef, useState } from 'react';

export interface ProductSectionTabItem {
    id: string;
    label: string;
    icon?: string;
}

interface ProductSectionTabsProps {
    items: ProductSectionTabItem[];
    isRTL: boolean;
}

/**
 * Sticky single-row horizontal jump-tabs bar for deep product pages (5,000+ words).
 *
 * Uses fragment links (<a href="#id">) so 100% of the content stays server-rendered
 * and crawlable in the DOM. Clicking a tab smoothly scrolls to that section AND
 * automatically opens any <details> CollapsibleSection inside it so mobile buyers
 * reach the exact spec, bench report, comparison, or FAQ in a single tap.
 *
 * Scrollspy uses native CSS `scroll-target-group: auto` + `:target-current` when
 * supported, falling back cleanly to IntersectionObserver on Firefox/Safari.
 */
export default function ProductSectionTabs({ items, isRTL }: ProductSectionTabsProps) {
    const [activeId, setActiveId] = useState<string>(items[0]?.id || '');
    const navRef = useRef<HTMLElement>(null);

    useEffect(() => {
        if (!items.length || typeof window === 'undefined') return;

        const supportsScrollTargetGroup =
            typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
                ? CSS.supports('scroll-target-group', 'auto')
                : false;

        if (supportsScrollTargetGroup) {
            const syncAriaCurrent = () => {
                const nav = navRef.current;
                if (!nav) return;
                const current = nav.querySelector('a:target-current');
                const href = current?.getAttribute('href');
                if (href && href.startsWith('#')) {
                    setActiveId(href.slice(1));
                }
            };
            syncAriaCurrent();
            document.addEventListener('scrollend', syncAriaCurrent, { passive: true });
            return () => document.removeEventListener('scrollend', syncAriaCurrent);
        }

        const sectionEls = items
            .map((item) => document.getElementById(item.id))
            .filter((el): el is HTMLElement => Boolean(el));

        if (!sectionEls.length) return;

        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries.find((entry) => entry.isIntersecting);
                if (visible?.target?.id) {
                    setActiveId(visible.target.id);
                }
            },
            { rootMargin: '-35% 0px -55% 0px', threshold: 0 },
        );

        sectionEls.forEach((el) => observer.observe(el));
        return () => observer.disconnect();
    }, [items]);

    // Keep the active tab scrolled into view inside the horizontal tab strip only.
    useEffect(() => {
        const nav = navRef.current;
        if (!nav || !activeId) return;
        const link = nav.querySelector(`a[href="#${CSS.escape(activeId)}"]`) as HTMLElement | null;
        if (link && typeof link.scrollIntoView === 'function') {
            try {
                link.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            } catch {
                /* noop */
            }
        }
    }, [activeId]);

    const handleTabClick = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
        const target = document.getElementById(id);
        if (!target) return;
        e.preventDefault();
        setActiveId(id);

        // Auto-expand native <details> CollapsibleSection inside the target so the
        // buyer lands immediately on open content instead of a closed heading.
        const details = target.tagName === 'DETAILS'
            ? (target as HTMLDetailsElement)
            : (target.querySelector('details') as HTMLDetailsElement | null);
        if (details && !details.open) {
            details.open = true;
        }

        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (typeof target.focus === 'function') {
            try {
                target.focus({ preventScroll: true });
            } catch {
                /* noop */
            }
        }
        try {
            window.history.replaceState(null, '', `#${id}`);
        } catch {
            /* noop */
        }
    };

    if (items.length < 2) return null;

    return (
        <div className="sticky top-16 md:top-[100px] z-30 mb-4 -mx-3 sm:-mx-4 px-3 sm:px-4 bg-white/95 dark:bg-gray-900/95 backdrop-blur border-b border-gray-200 dark:border-gray-800 shadow-sm">
            <nav
                ref={navRef}
                aria-label={isRTL ? 'أقسام صفحة المنتج' : 'Product page sections'}
                className="flex flex-nowrap items-center gap-1 overflow-x-auto scrollbar-hide snap-x [scroll-target-group:auto] [scroll-padding-inline:1rem]"
            >
                {items.map((item) => {
                    const isActive = activeId === item.id;
                    return (
                        <a
                            key={item.id}
                            href={`#${item.id}`}
                            aria-current={isActive ? 'true' : 'false'}
                            onClick={(e) => handleTabClick(e, item.id)}
                            className={`
                                relative flex-none snap-start inline-flex items-center gap-1.5 px-3.5 py-3 text-sm font-semibold whitespace-nowrap
                                transition-colors duration-150
                                ${isActive
                                    ? 'text-blue-700 dark:text-blue-400 target-current after:content-[""] after:absolute after:inset-x-2 after:bottom-0 after:border-b-[3px] after:border-blue-600 dark:after:border-blue-400'
                                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}
                            `}
                        >
                            {item.icon && <span aria-hidden="true">{item.icon}</span>}
                            <span>{item.label}</span>
                        </a>
                    );
                })}
            </nav>
        </div>
    );
}
