"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown, Menu, Sparkles, X, ArrowUpRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { aiLabLink, mainNav, type NavItem } from "@/content/navigation";
import { services, servicePath } from "@/content/services";
import { Logo } from "@/components/ui/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { Magnetic } from "@/components/ui/Interactive";
import { ServiceIcon } from "@/components/ui/ServiceIcon";
import { originFrom } from "@/lib/ui-effects";
import { cn } from "@/lib/utils";

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

const menuId = (item: NavItem) => `${item.href.replace(/[^a-z0-9]+/gi, "") || "home"}-menu`;

/** Link attributes for an item that may open in a new tab (own-site pages keep the opener so attribution carries over). */
const newTabProps = (newTab?: boolean) => (newTab ? { target: "_blank", rel: "opener" } : {});

/** The AI Lab has its own window: this button opens it in a new tab. */
function AiLabButton({ className, large }: { className?: string; large?: boolean }) {
  return (
    <a
      href={aiLabLink.href}
      {...newTabProps(true)}
      className={cn(
        "group relative inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-electric via-[#1f8cff] to-aqua font-semibold text-white shadow-lg shadow-electric/25 transition-transform hover:-translate-y-0.5",
        large ? "h-12 justify-center px-6 text-base" : "h-10 px-4 text-sm",
        className,
      )}
    >
      <Sparkles aria-hidden className={large ? "size-5" : "size-4"} />
      {aiLabLink.label}
      <ArrowUpRight aria-hidden className={cn("opacity-80 transition-transform group-hover:-translate-y-px group-hover:translate-x-px", large ? "size-5" : "size-4")} />
      <span className="sr-only"> (opens in a new window)</span>
    </a>
  );
}

export function Header() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverOpenedAt = useRef(0);
  const navRef = useRef<HTMLElement>(null);
  const burgerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close menus on navigation
  useEffect(() => {
    setMenuOpen(false);
    setOpenMenu(null);
  }, [pathname]);

  useEffect(() => {
    document.documentElement.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [menuOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setMenuOpen(false);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpenMenu(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, []);

  const openDropdown = (key: string) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (openMenu !== key) hoverOpenedAt.current = Date.now();
    setOpenMenu(key);
  };
  const scheduleClose = () => {
    closeTimer.current = setTimeout(() => setOpenMenu(null), 160);
  };

  return (
    <header
      className={cn(
        "theme-dark fixed inset-x-0 top-0 z-50 text-fg transition-[background-color,border-color,backdrop-filter] duration-500",
        scrolled || menuOpen ? "border-b border-line bg-ink/85 backdrop-blur-xl" : "border-b border-transparent bg-gradient-to-b from-ink/50 to-transparent",
      )}
    >
      <div className={cn("container-x flex items-center justify-between gap-6 transition-[height] duration-500 ease-[var(--ease-out-expo)]", scrolled || menuOpen ? "h-18" : "h-24")}>
        <Logo priority className={cn("transition-[height] duration-500 ease-[var(--ease-out-expo)]", scrolled || menuOpen ? "h-12 sm:h-14" : "h-16 sm:h-[5.25rem]")} />

        <nav ref={navRef} aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {mainNav.map((item) => {
              const active = isActive(pathname, item.href);
              if (item.children) {
                const open = openMenu === item.href;
                const id = menuId(item);
                return (
                  <li key={item.href} className="relative" onMouseEnter={() => openDropdown(item.href)} onMouseLeave={scheduleClose}>
                    <div className="flex items-center">
                      <Link
                        href={item.href}
                        className={cn("relative whitespace-nowrap rounded-full px-3 py-2 text-sm transition-colors xl:px-3.5", active ? "text-fg" : "text-body hover:text-fg")}
                        aria-current={active ? "page" : undefined}
                      >
                        {item.label}
                        {active && <ActiveDot />}
                      </Link>
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={id}
                        aria-label={`Show ${item.label.toLowerCase()} menu`}
                        onClick={() => {
                          // A mouse hover may have just opened the menu — keep it open rather than toggling it shut.
                          if (open && Date.now() - hoverOpenedAt.current < 400) return;
                          setOpenMenu(open ? null : item.href);
                        }}
                        className="-ml-2 rounded-full p-1.5 text-body hover:text-fg"
                      >
                        <ChevronDown aria-hidden className={cn("size-4 transition-transform duration-300", open && "rotate-180")} />
                      </button>
                    </div>
                    <AnimatePresence>
                      {open && (
                        <DropdownPanel id={id} className={cn("absolute left-1/2 top-full mt-3 -translate-x-1/2", item.href === "/solutions" ? "w-[min(92vw,720px)]" : "w-[min(92vw,430px)]")}>
                          <div
                            className="ring-gradient overflow-hidden rounded-2xl border border-line p-3 shadow-2xl shadow-black/60 backdrop-blur-xl"
                            style={{ background: "rgb(8 20 39 / 0.97)" }}
                          >
                            <SolutionsPanel />
                          </div>
                        </DropdownPanel>
                      )}
                    </AnimatePresence>
                  </li>
                );
              }
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    {...newTabProps(item.newTab)}
                    className={cn(
                      "relative flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-2 text-sm transition-colors xl:px-3.5",
                      active ? "text-fg" : "text-body hover:text-fg",
                    )}
                  >
                    {item.label}
                    {item.newTab && (
                      <>
                        <ArrowUpRight aria-hidden className="size-3.5 opacity-70" />
                        <span className="sr-only"> (opens in a new tab)</span>
                      </>
                    )}
                    {active && <ActiveDot />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex items-center gap-3">
          <AiLabButton className="max-[380px]:hidden" />
          {/* Between lg and xl the full menu (which includes Contact) leaves no room for this button. */}
          <Magnetic className="lg:max-xl:hidden">
            <ButtonLink href="/contact" size="sm" arrow>
              Let&apos;s Talk Growth
            </ButtonLink>
          </Magnetic>
          <button
            ref={burgerRef}
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-full border border-line-strong text-fg lg:hidden"
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
        </div>
      </div>

      <AnimatePresence>{menuOpen && <MobileMenu pathname={pathname} originRef={burgerRef} />}</AnimatePresence>
    </header>
  );
}

/**
 * Origin-aware dropdown: it unfolds out of the chevron that opened it rather than from its own centre.
 * Geometry is read from offsets (which ignore transforms), relative to the shared <li>.
 */
function DropdownPanel({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  useLayoutEffect(() => {
    const panel = ref.current;
    const li = panel?.parentElement;
    const trigger = li?.querySelector<HTMLElement>(`[aria-controls="${id}"]`);
    if (!panel || !li || !trigger) return;
    // The panel is centred under the <li> (left-1/2 -translate-x-1/2), so its left edge is half the width difference.
    const o = originFrom(
      { left: trigger.offsetLeft, top: trigger.offsetTop, width: trigger.offsetWidth, height: trigger.offsetHeight },
      { left: (li.offsetWidth - panel.offsetWidth) / 2, top: panel.offsetTop },
    );
    panel.style.transformOrigin = `${o.x}px ${o.y}px`;
  }, [id]);
  return (
    <motion.div
      ref={ref}
      id={id}
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, filter: "blur(4px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, filter: "blur(2px)" }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function SolutionsPanel() {
  return (
    <>
      <ul className="grid grid-cols-2 gap-1">
        {services.map((s) => (
          <li key={s.slug}>
            <Link href={servicePath(s.slug)} className="group flex gap-3 rounded-xl p-3 transition-colors hover:bg-card-hover focus-visible:bg-card-hover">
              <ServiceIcon name={s.icon} className="size-9 shrink-0" />
              <span>
                <span className="flex items-center gap-1 font-display text-sm font-medium text-fg">
                  {s.shortName}
                  <ArrowUpRight aria-hidden className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-muted">{s.headline}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center justify-between rounded-xl bg-card px-4 py-3 text-sm">
        <span className="text-muted">Not sure where to start?</span>
        <Link href="/opportunity-finder" className="font-medium text-muted hover:text-fg">
          Discover your AI advantage →
        </Link>
      </div>
    </>
  );
}

function ActiveDot() {
  return (
    <motion.span
      layoutId="nav-active"
      aria-hidden
      className="absolute inset-x-3.5 -bottom-0.5 h-px bg-gradient-to-r from-electric via-aqua to-fresh"
      transition={{ type: "spring", stiffness: 380, damping: 32 }}
    />
  );
}

/** Header bar height while the menu is open (h-18): the menu starts right below it. */
const OPEN_BAR_PX = 72;

function MobileMenu({ pathname, originRef }: { pathname: string; originRef: RefObject<HTMLButtonElement | null> }) {
  const reduce = useReducedMotion();
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(mainNav.filter((i) => i.children).map((i) => [i.href, isActive(pathname, i.href)])),
  );
  // Origin-aware: the menu opens as a circle growing out of the menu button (and closes back into it).
  const [clip] = useState(() => {
    const b = originRef.current?.getBoundingClientRect();
    const o = b
      ? originFrom({ left: b.left, top: (OPEN_BAR_PX - b.height) / 2, width: b.width, height: b.height }, { left: 0, top: OPEN_BAR_PX })
      : { x: window.innerWidth - 40, y: -OPEN_BAR_PX / 2 };
    const r = Math.ceil(Math.hypot(Math.max(o.x, window.innerWidth - o.x), window.innerHeight));
    return { from: `circle(0px at ${o.x}px ${o.y}px)`, to: `circle(${r}px at ${o.x}px ${o.y}px)` };
  });
  return (
    <motion.nav
      id="mobile-menu"
      data-lenis-prevent
      aria-label="Mobile"
      initial={reduce ? { opacity: 0 } : { clipPath: clip.from }}
      animate={reduce ? { opacity: 1 } : { clipPath: clip.to }}
      exit={reduce ? { opacity: 0 } : { clipPath: clip.from }}
      transition={{ duration: reduce ? 0.2 : 0.5, ease: [0.16, 1, 0.3, 1] }}
      className="h-[calc(100dvh-4.5rem)] overflow-y-auto border-t border-line bg-section lg:hidden"
    >
      <ul className="container-x flex flex-col py-6">
        {mainNav.map((item, i) => (
          <motion.li
            key={item.href}
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.05 + i * 0.04 }}
            className="border-b border-line"
          >
            {item.children ? (
              <>
                <div className="flex items-center justify-between">
                  <Link href={item.href} className={cn("block py-4 font-display text-2xl", isActive(pathname, item.href) ? "text-gradient" : "text-fg")}>
                    {item.label}
                  </Link>
                  <button
                    type="button"
                    className="rounded-full p-2 text-body"
                    aria-expanded={Boolean(expanded[item.href])}
                    aria-label={`Toggle ${item.label.toLowerCase()} list`}
                    onClick={() => setExpanded((e) => ({ ...e, [item.href]: !e[item.href] }))}
                  >
                    <ChevronDown aria-hidden className={cn("size-5 transition-transform", expanded[item.href] && "rotate-180")} />
                  </button>
                </div>
                {expanded[item.href] && (
                  <ul className="pb-4 pl-1">
                    {item.children.map((c) => (
                      <li key={c.href}>
                        <Link href={c.href} {...newTabProps(c.newTab)} className={cn("flex items-center gap-2 py-2 text-base", pathname === c.href ? "text-muted" : "text-body")}>
                          {c.label}
                          {c.newTab && (
                            <>
                              <ArrowUpRight aria-hidden className="size-4 opacity-60" />
                              <span className="sr-only"> (opens in a new tab)</span>
                            </>
                          )}
                          {c.badge && <span className="rounded-full bg-card px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted">{c.badge}</span>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <Link
                href={item.href}
                aria-current={isActive(pathname, item.href) ? "page" : undefined}
                {...newTabProps(item.newTab)}
                className={cn("flex items-center gap-2 py-4 font-display text-2xl", isActive(pathname, item.href) ? "text-gradient" : "text-fg")}
              >
                {item.label}
                {item.newTab && (
                  <>
                    <ArrowUpRight aria-hidden className="size-5 opacity-60" />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </>
                )}
              </Link>
            )}
          </motion.li>
        ))}
      </ul>
      <div className="container-x flex flex-col gap-3 pb-10">
        <AiLabButton large className="w-full" />
        <ButtonLink href="/contact" size="lg" arrow className="w-full">
          Let&apos;s Talk Growth
        </ButtonLink>
      </div>
    </motion.nav>
  );
}
