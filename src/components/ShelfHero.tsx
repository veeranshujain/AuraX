import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, Compass, Eye, Pause, Play, X } from 'lucide-react';
import {
  CATEGORY_DEFINITIONS,
  Category,
  Currency,
  Product,
  formatInrPrice,
  getEffectivePriceInr,
  sortProductsByCategorySequence,
} from '../data/products';
import { ProductTextures, getMaterialTextures } from '../utils/textures';
import {
  PROCEDURAL_SPINE_AR,
  STANDARD_SHELF_BOOK_AR,
  getShelfBookDimensions,
} from '../utils/coverAspect';
import { EditableWrapper, EditTarget } from './EditableOverlay';

interface ShelfHeroProps {
  products: Product[];
  textures: Record<string, ProductTextures>;
  currency: Currency;
  announcementBanner?: string;
  heroTagline?: string;
  focusSignal: { productId: string; nonce: number } | null;
  onActiveProductChange: (productId: string) => void;
  onInspect: (productId: string, originRect: DOMRect | null) => void;
  onExploreStore: () => void;
  cursorSuspended: boolean;
  editMode?: boolean;
  onEditTarget?: (target: EditTarget) => void;
}

const PLANK_COUNT = 25;
const SPINE_AR = PROCEDURAL_SPINE_AR;
const COVER_AR = STANDARD_SHELF_BOOK_AR;

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

function easeOut3(x: number) {
  return 1 - Math.pow(1 - x, 3);
}

function easeInOut2(x: number) {
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

const MARQUEE_SPEED_PX_PER_SEC = 44;

const AnnouncementMarquee: React.FC<{ text: string }> = ({ text }) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const group1Ref = useRef<HTMLDivElement | null>(null);
  const firstUnitRef = useRef<HTMLSpanElement | null>(null);
  const offsetRef = useRef(0);
  const groupWidthRef = useRef(0);
  const [repeatCount, setRepeatCount] = useState(4);

  useEffect(() => {
    let cancelled = false;

    const measure = () => {
      if (cancelled) return;
      const viewportEl = viewportRef.current;
      const firstUnitEl = firstUnitRef.current;
      const groupEl = group1Ref.current;
      if (!viewportEl || !firstUnitEl || !groupEl) return;

      const viewportW = viewportEl.clientWidth;
      const unitW = firstUnitEl.getBoundingClientRect().width;
      if (viewportW > 0 && unitW > 0) {
        const needed = Math.min(24, Math.max(2, Math.ceil((viewportW + unitW) / unitW)));
        setRepeatCount((prev) => (prev === needed ? prev : needed));
      }

      const groupW = groupEl.getBoundingClientRect().width;
      if (groupW > 0) {
        groupWidthRef.current = groupW;
        offsetRef.current = offsetRef.current % groupW;
        if (trackRef.current) {
          trackRef.current.style.transform = `translate3d(${(-offsetRef.current).toFixed(2)}px, 0, 0)`;
        }
      }
    };

    measure();
    const rafMeasure = requestAnimationFrame(measure);

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            measure();
          })
        : null;
    if (ro) {
      if (viewportRef.current) ro.observe(viewportRef.current);
      if (group1Ref.current) ro.observe(group1Ref.current);
    }

    window.addEventListener('resize', measure);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafMeasure);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [text, repeatCount]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const groupW =
        groupWidthRef.current || group1Ref.current?.getBoundingClientRect().width || 0;
      if (groupW > 0 && trackRef.current) {
        groupWidthRef.current = groupW;
        const next = (offsetRef.current + MARQUEE_SPEED_PX_PER_SEC * dt) % groupW;
        offsetRef.current = next;
        trackRef.current.style.transform = `translate3d(${(-next).toFixed(2)}px, 0, 0)`;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const units = useMemo(() => Array.from({ length: repeatCount }, (_, i) => i), [repeatCount]);

  return (
    <div ref={viewportRef} className="hero-marquee-viewport" aria-label={text}>
      <div ref={trackRef} className="hero-marquee-track">
        <div ref={group1Ref} className="hero-marquee-group">
          {units.map((idx) => (
            <span
              key={`g1-${idx}`}
              ref={idx === 0 ? firstUnitRef : undefined}
              className="hero-marquee-unit"
            >
              <span className="hero-marquee-item">{text}</span>
              <span className="hero-marquee-sep" aria-hidden="true">•</span>
            </span>
          ))}
        </div>
        <div className="hero-marquee-group" aria-hidden="true">
          {units.map((idx) => (
            <span key={`g2-${idx}`} className="hero-marquee-unit">
              <span className="hero-marquee-item">{text}</span>
              <span className="hero-marquee-sep">•</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};

export const ShelfHero: React.FC<ShelfHeroProps> = ({
  products,
  textures,
  currency: _currency,
  announcementBanner,
  heroTagline,
  focusSignal,
  onActiveProductChange,
  onInspect,
  onExploreStore,
  cursorSuspended,
  editMode = false,
  onEditTarget,
}) => {
  const orderedProducts = useMemo(
    () => sortProductsByCategorySequence(products),
    [products],
  );
  const count = Math.max(1, orderedProducts.length);
  const repeats = Math.max(2, Math.ceil(32 / count));
  const total = count * repeats;

  const initialIdx = 0;

  const heroRef = useRef<HTMLElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const shelfRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const playRef = useRef<HTMLButtonElement>(null);
  const tabsWrapRef = useRef<HTMLDivElement>(null);
  const tabIndRef = useRef<HTMLDivElement>(null);
  const tabBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const plankElsRef = useRef<(HTMLDivElement | null)[]>([]);
  const shadowElsRef = useRef<(HTMLDivElement | null)[]>([]);
  const reflElsRef = useRef<(HTMLDivElement | null)[]>([]);
  const tapeElsRef = useRef<(HTMLDivElement | null)[]>([]);
  const spElsRef = useRef<(HTMLDivElement | null)[]>([]);
  const cvElsRef = useRef<(HTMLDivElement | null)[]>([]);
  const bkElsRef = useRef<(HTMLDivElement | null)[]>([]);

  const capTitleRef = useRef<HTMLDivElement>(null);
  const capSubRef = useRef<HTMLDivElement>(null);
  const capMetaRef = useRef<HTMLDivElement>(null);

  const [activeCategory, setActiveCategory] = useState<Category>('ALL');
  const [tabsScrollState, setTabsScrollState] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });
  const materials = useMemo(() => getMaterialTextures(), []);

  const productsRef = useRef(orderedProducts);
  productsRef.current = orderedProducts;
  const countRef = useRef(count);
  countRef.current = count;
  const totalRef = useRef(total);
  totalRef.current = total;
  const onActiveChangeRef = useRef(onActiveProductChange);
  onActiveChangeRef.current = onActiveProductChange;
  const onInspectRef = useRef(onInspect);
  onInspectRef.current = onInspect;
  const cursorSuspendedRef = useRef(cursorSuspended);
  cursorSuspendedRef.current = cursorSuspended;

  // Tour Mode state (preserved 3D shelf — auto-rotates catalog, pauses on hover/tap)
  const [tourActive, setTourActive] = useState(false);
  const [tourPaused, setTourPaused] = useState(false);
  const [tourHoverPaused, setTourHoverPaused] = useState(false);
  const tourStateRef = useRef({ active: false, paused: false, hoverPaused: false });
  tourStateRef.current = {
    active: tourActive,
    paused: tourPaused,
    hoverPaused: tourHoverPaused,
  };

  const initialSlot = count + initialIdx;

  // Mutable animation state inside rAF
  const animRef = useRef({
    s: initialSlot - 0.49,
    targetS: initialSlot,
    hoverSlot: -1,
    hoverAmts: new Float32Array(Math.max(64, total)),
    tiltX: 0,
    tiltY: 0,
    txTarget: 0,
    tyTarget: 0,
    dragX: 0,
    dragStartX: 0,
    dragStartS: initialSlot,
    dragging: false,
    moved: false,
    activeIdx: initialIdx,
    lastCaptionIdx: -1,
    lastCategory: 'ALL' as Category,
    jumpingToCategory: null as Category | null,
    userScrolled: false,
    H: 360,
    ws: 60,
    d: 185,
    gap: 10,
    reducedMotion: false,
    lastFrameMs: 0,
  });

  // Tour rotation velocity in catalog slots/sec (exported logic mirrors ShelfHero constant cleanly)
  const TOUR_SPEED_SLOTS_PER_SEC = 1.55;

  if (animRef.current.hoverAmts.length < total) {
    animRef.current.hoverAmts = new Float32Array(total + 16);
  }

  const updateTabsScrollFade = () => {
    const wrap = tabsWrapRef.current;
    if (!wrap) return;
    const maxScroll = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
    const hasOverflow = maxScroll > 4;
    const left = hasOverflow && wrap.scrollLeft > 4;
    const right = hasOverflow && wrap.scrollLeft < maxScroll - 4;
    setTabsScrollState((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right },
    );
  };

  // Position category sliding indicator
  const positionTabIndicator = (cat: Category, instant = false) => {
    const ind = tabIndRef.current;
    const btn = tabBtnRefs.current[cat];
    if (!ind || !btn) return;
    if (instant) ind.classList.add('no-anim');
    ind.style.width = `${btn.offsetWidth}px`;
    ind.style.transform = `translateX(${btn.offsetLeft}px)`;
    if (instant) {
      void ind.offsetWidth;
      ind.classList.remove('no-anim');
    }
    updateTabsScrollFade();
  };

  // Masked caption slide helper (WAAPI)
  const swapLine = (
    el: HTMLDivElement | null,
    text: string,
    delay: number,
    dir: number,
    immediate: boolean,
  ) => {
    if (!el) return;
    const kids = Array.from(el.children) as HTMLElement[];
    const current = kids[kids.length - 1];
    if (current && current.textContent === text && !immediate) return;

    const fresh = document.createElement('span');
    fresh.textContent = text;
    el.appendChild(fresh);

    if (immediate || animRef.current.reducedMotion || !current) {
      kids.forEach((k) => k.remove());
      return;
    }

    const d = dir || 1;
    current.animate(
      [
        { transform: 'translateY(0%)' },
        { transform: `translateY(${-115 * d}%)` },
      ],
      { duration: 650, delay, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' },
    );

    const anim = fresh.animate(
      [
        { transform: `translateY(${115 * d}%)` },
        { transform: 'translateY(0%)' },
      ],
      { duration: 650, delay, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' },
    );

    anim.finished
      .then(() => {
        kids.forEach((k) => {
          if (k.parentNode === el) el.removeChild(k);
        });
        fresh.style.transform = '';
      })
      .catch(() => {});
  };

  const formatMetaLine = (p: Product) => {
    const effInr = getEffectivePriceInr(p);
    const disc = p.discountPercent && p.discountPercent > 0 ? ` (-${p.discountPercent}%)` : '';
    return `${p.categoryLabel.toUpperCase()} · ${p.shortFormat} · ${formatInrPrice(effInr)}${disc}`;
  };

  const renderCaption = (idx: number, dir = 1, immediate = false) => {
    const p = productsRef.current[idx];
    if (!p) return;
    swapLine(capTitleRef.current, p.title, 0, dir, immediate);
    swapLine(capSubRef.current, p.editionLine, 55, dir, immediate);
    swapLine(capMetaRef.current, formatMetaLine(p), 110, dir, immediate);
  };

  useEffect(() => {
    const idx = clamp(animRef.current.activeIdx, 0, Math.max(0, orderedProducts.length - 1));
    const p = orderedProducts[idx];
    if (p) {
      renderCaption(idx, 1, true);
    }
  }, [_currency, orderedProducts]);

  // Sync external focus requests (from Catalog Drawer or Store Grid)
  useEffect(() => {
    if (!focusSignal) return;
    const targetMod = orderedProducts.findIndex((p) => p.id === focusSignal.productId);
    if (targetMod < 0) return;
    const st = animRef.current;
    st.jumpingToCategory = null;
    st.userScrolled = true;
    const targetProduct = orderedProducts[targetMod];
    if (targetProduct && targetProduct.category !== st.lastCategory) {
      st.lastCategory = targetProduct.category;
      setActiveCategory(targetProduct.category);
    }
    const n = countRef.current;
    const currentMod = ((Math.round(st.targetS) % n) + n) % n;
    if (targetMod === currentMod) return;
    let diff = targetMod - currentMod;
    if (diff > n / 2) diff -= n;
    if (diff < -n / 2) diff += n;
    st.targetS = Math.round(st.targetS) + diff;
  }, [focusSignal, orderedProducts]);

  // Measure shelf dimensions & position curved architectural shelf plinth segments
  useEffect(() => {
    const measure = () => {
      const st = animRef.current;
      const mobile = window.innerWidth < 768;
      const probeH = probeRef.current?.getBoundingClientRect().height || 340;
      const uniformDims = getShelfBookDimensions(probeH);
      st.H = uniformDims.bookH;
      st.ws = uniformDims.spineW;
      st.d = uniformDims.bookW;
      st.gap = Math.max(8, Math.round(st.ws * 0.22));

      const pitch = st.ws + st.gap;
      const openPush = Math.max(0, (st.d - st.ws) * 0.68);
      const segW = Math.ceil(pitch * 1.32 + openPush * 0.28);
      const shelfD = Math.round(st.d * 1.65);

      if (shelfRef.current) {
        shelfRef.current.style.setProperty('--ws', `${st.ws}px`);
        shelfRef.current.style.setProperty('--d', `${st.d}px`);
        shelfRef.current.style.setProperty('--seg-w', `${segW}px`);
        shelfRef.current.style.setProperty('--shelf-d', `${shelfD}px`);
      }

      const curveK = mobile ? 4.4 : 6.8;
      const half = Math.floor(PLANK_COUNT / 2);
      for (let k = 0; k < PLANK_COUNT; k++) {
        const seg = plankElsRef.current[k];
        if (!seg) continue;
        const uSeg = k - half;
        const absUSeg = Math.abs(uSeg);
        const xSeg =
          uSeg * pitch + (uSeg === 0 ? 0 : Math.sign(uSeg) * openPush * 0.72);
        const zSeg = -Math.min(270, uSeg * uSeg * curveK);
        const yawSeg = clamp(uSeg * 2.85, -24, 24);
        seg.style.zIndex = String(180 - absUSeg * 5);
        seg.style.transform = `translate3d(${xSeg.toFixed(1)}px, 0px, ${zSeg.toFixed(1)}px) rotateY(${yawSeg.toFixed(2)}deg)`;
      }

      positionTabIndicator(activeCategory, true);
    };

    animRef.current.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    measure();
    window.addEventListener('resize', measure);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => positionTabIndicator(activeCategory, true));
    }
    return () => window.removeEventListener('resize', measure);
  }, [activeCategory]);

  useEffect(() => {
    positionTabIndicator(activeCategory, false);
    const btn = tabBtnRefs.current[activeCategory];
    const wrap = tabsWrapRef.current;
    if (btn && wrap && wrap.scrollWidth > wrap.clientWidth) {
      const maxScroll = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
      const targetLeft = clamp(
        btn.offsetLeft - wrap.clientWidth / 2 + btn.offsetWidth / 2,
        0,
        maxScroll,
      );
      wrap.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }
    updateTabsScrollFade();
  }, [activeCategory]);

  useEffect(() => {
    const st = animRef.current;
    const n = countRef.current;
    const mod = ((Math.round(st.targetS) % n) + n) % n;
    st.activeIdx = mod;
    st.lastCaptionIdx = mod;
    renderCaption(mod, 1, true);
  }, []);

  // Main 60fps 3D Curved Shelf Physics, Lighting, Reflections & Shadows rAF loop
  useEffect(() => {
    let rafId = 0;

    const step = (idxDelta: number) => {
      const st = animRef.current;
      st.jumpingToCategory = null;
      st.userScrolled = true;
      st.targetS = Math.round(st.targetS) + idxDelta;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (cursorSuspendedRef.current) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (
          document.activeElement === document.body ||
          shelfRef.current?.contains(document.activeElement)
        ) {
          e.preventDefault();
          const st = animRef.current;
          const n = countRef.current;
          const tot = totalRef.current;
          const centerSlot = ((Math.round(st.targetS) % tot) + tot) % tot;
          const cv = cvElsRef.current[centerSlot];
          const p = productsRef.current[centerSlot % n];
          if (p) {
            onInspectRef.current(p.id, cv ? cv.getBoundingClientRect() : null);
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);

    const frame = (now: number) => {
      const st = animRef.current;
      const mobile = window.innerWidth < 768;
      const n = countRef.current;
      const tot = totalRef.current;
      const dt =
        st.lastFrameMs > 0 ? clamp((now - st.lastFrameMs) / 1000, 0.001, 0.05) : 0.016;
      st.lastFrameMs = now;

      const tState = tourStateRef.current;
      const tourShouldRotate =
        tState.active &&
        !tState.paused &&
        !tState.hoverPaused &&
        !cursorSuspendedRef.current &&
        !st.dragging;

      if (tourShouldRotate) {
        st.jumpingToCategory = null;
        st.userScrolled = true;
        st.targetS += dt * TOUR_SPEED_SLOTS_PER_SEC;
      }

      if (!st.dragging) {
        const diff = st.targetS - st.s;
        if (st.reducedMotion && !tourShouldRotate) {
          st.s = st.targetS;
        } else {
          const followFactor = tourShouldRotate ? 1 - Math.exp(-8.5 * dt) : 0.11;
          st.s += diff * followFactor;
          if (Math.abs(diff) < 0.0008) st.s = st.targetS;
        }
      }

      if (st.s > n * 2) {
        st.s -= n;
        st.targetS -= n;
        st.dragStartS -= n;
      } else if (st.s < n) {
        st.s += n;
        st.targetS += n;
        st.dragStartS += n;
      }

      st.tiltX = lerp(st.tiltX, st.txTarget, 0.12);
      st.tiltY = lerp(st.tiltY, st.tyTarget, 0.12);

      if (st.jumpingToCategory) {
        const diffRemaining = Math.abs(st.targetS - st.s);
        if (diffRemaining < 0.35) {
          st.jumpingToCategory = null;
        }
      }

      const nearest = ((Math.round(st.s) % n) + n) % n;
      if (nearest !== st.lastCaptionIdx) {
        const dir = st.targetS >= st.s ? 1 : -1;
        st.lastCaptionIdx = nearest;
        st.activeIdx = nearest;
        renderCaption(nearest, dir, false);
        const p = productsRef.current[nearest];
        if (p) {
          onActiveChangeRef.current(p.id);
        }
      }

      if (!st.jumpingToCategory && (st.userScrolled || st.lastCategory !== 'ALL')) {
        const visibleProd = productsRef.current[nearest];
        if (visibleProd && visibleProd.category !== st.lastCategory) {
          st.lastCategory = visibleProd.category;
          setActiveCategory(visibleProd.category);
        }
      }

      const pitch = st.ws + st.gap;
      const openPush = Math.max(0, (st.d - st.ws) * 0.68);
      const liftY = mobile ? -10 : -18;
      const zPush = mobile ? 95 : 148;
      const curveK = mobile ? 4.4 : 6.8;

      let centerCoverSlot = -1;
      let minDist = Infinity;

      for (let i = 0; i < tot; i++) {
        const el = tapeElsRef.current[i];
        const sp = spElsRef.current[i];
        const cv = cvElsRef.current[i];
        const bk = bkElsRef.current[i];
        const sh = shadowElsRef.current[i];
        const rf = reflElsRef.current[i];
        if (!el || !sp || !cv) continue;

        let u = i - st.s;
        while (u > tot / 2) u -= tot;
        while (u < -tot / 2) u += tot;

        const absU = Math.abs(u);
        if (absU < minDist) {
          minDist = absU;
          centerCoverSlot = i;
        }

        const rawT = clamp(1 - absU / 0.85, 0, 1);
        const t = easeInOut2(rawT);

        const targetHover = st.hoverSlot === i && t < 0.35 ? 1 : 0;
        st.hoverAmts[i] = lerp(st.hoverAmts[i], targetHover, 0.16);
        const hAmt = st.hoverAmts[i];

        const pushSign = u === 0 ? 0 : Math.sign(u);
        const neighborFactor = easeOut3(clamp(1 - Math.abs(st.s - Math.round(st.s)), 0, 1));
        const x =
          u * pitch +
          pushSign * openPush * (absU > 0.15 ? 1 : absU / 0.15) * (0.4 + 0.6 * neighborFactor);

        // Curved shelf arc depth + natural gallery arc yaw
        const arcZ = -Math.min(270, u * u * curveK);
        const arcYaw = clamp(u * 2.85, -24, 24);

        const y = t * liftY + hAmt * -14;
        const z = arcZ + t * zPush + hAmt * 22;
        const ry = arcYaw * (1 - t) - t * 90 + t * st.tiltX * 6.5;
        const rz = t * -4.2 + t * st.tiltY * 2.2;
        const rx = t * -st.tiltY * 4.2;

        const zIdx = Math.round(520 - absU * 10 + t * 220 + hAmt * 25);
        el.style.zIndex = String(zIdx);
        el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateY(${ry.toFixed(2)}deg) rotateX(${rx.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg)`;

        const spShade = clamp(t * 0.44 + absU * 0.032, 0, 0.56);
        const cvShade = clamp((1 - t) * 0.34 + absU * 0.024, 0, 0.52);
        const bkShade = clamp(0.18 + absU * 0.028, 0.18, 0.64);
        sp.style.setProperty('--shade', spShade.toFixed(3));
        cv.style.setProperty('--shade', cvShade.toFixed(3));
        if (bk) bk.style.setProperty('--shade', bkShade.toFixed(3));

        if (t > 0.05) {
          const sx = clamp(50 + st.tiltX * 28 - (1 - t) * 18, 12, 88);
          const sy = clamp(32 + st.tiltY * 22, 12, 84);
          cv.style.setProperty('--sx', `${sx.toFixed(1)}%`);
          cv.style.setProperty('--sy', `${sy.toFixed(1)}%`);
        }

        if (sh) {
          const curveSlideX = arcYaw * 0.55;
          const tiltSlideX = st.tiltX * (5 + t * 14);
          const tiltSlideZ = -st.tiltY * (3 + t * 10);
          const shX = x + t * 4 + curveSlideX + tiltSlideX;
          const shZ = arcZ + t * (zPush * 0.35) + hAmt * 8 + tiltSlideZ;
          const shRy = arcYaw * (1 - t) - t * 90 + t * st.tiltX * 5.5;
          const curveStretch = 1 + Math.min(0.28, absU * 0.04);
          const tiltStretchX = 1 + Math.abs(st.tiltX) * (0.08 + t * 0.24);
          const tiltStretchZ = 1 + Math.abs(st.tiltY) * (0.06 + t * 0.16);
          const shScaleX = (1 + t * 1.15 + hAmt * 0.25) * curveStretch * tiltStretchX;
          const shScaleZ = (1 + t * 0.35 + hAmt * 0.2) * curveStretch * tiltStretchZ;
          const shOp = clamp(1 - t * 0.16 - hAmt * 0.24 - absU * 0.065, 0.14, 1);
          const shBlur = clamp(0.7 + absU * 0.55 + t * 1.4 + hAmt * 1.8, 0.7, 5.5);
          sh.style.zIndex = String(Math.round(240 - absU * 5));
          sh.style.opacity = shOp.toFixed(3);
          sh.style.setProperty('--sh-blur', `${shBlur.toFixed(1)}px`);
          sh.style.transform = `translate3d(${shX.toFixed(2)}px, 0px, ${shZ.toFixed(2)}px) rotateY(${shRy.toFixed(2)}deg) scale3d(${shScaleX.toFixed(2)}, 1, ${shScaleZ.toFixed(2)})`;
        }

        if (rf) {
          const rfOp = clamp((1 - t * 0.42) * (1 - hAmt * 0.62) * (1 - absU * 0.07) * 0.28, 0.02, 0.30);
          const rfZ = arcZ + t * (zPush * 0.28) + hAmt * 6;
          rf.style.zIndex = String(Math.round(220 - absU * 5));
          rf.style.opacity = rfOp.toFixed(3);
          rf.style.transform = `translate3d(${x.toFixed(2)}px, 0px, ${rfZ.toFixed(2)}px) rotateY(${ry.toFixed(2)}deg)`;
        }
      }

      if (playRef.current && shelfRef.current && centerCoverSlot >= 0) {
        const cv = cvElsRef.current[centerCoverSlot];
        const hero = heroRef.current;
        if (cv && hero) {
          const r = cv.getBoundingClientRect();
          const hr = hero.getBoundingClientRect();
          const px = r.left - hr.left + 10;
          const py = r.bottom - hr.top - 10;
          playRef.current.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const jumpToCategory = (cat: Category) => {
    setActiveCategory(cat);
    const st = animRef.current;
    st.lastCategory = cat;
    st.jumpingToCategory = cat;
    st.userScrolled = false;
    const firstMod =
      cat === 'ALL' ? 0 : orderedProducts.findIndex((p) => p.category === cat);
    if (firstMod < 0) {
      st.jumpingToCategory = null;
      return;
    }
    const n = count;
    const currentMod = ((Math.round(st.targetS) % n) + n) % n;
    let diff = firstMod - currentMod;
    if (diff > n / 2) diff -= n;
    if (diff < -n / 2) diff += n;
    st.targetS = Math.round(st.targetS) + diff;
  };

  const stepShelf = (delta: number) => {
    const st = animRef.current;
    st.jumpingToCategory = null;
    st.userScrolled = true;
    st.targetS = Math.round(st.targetS) + delta;
  };

  useEffect(() => {
    const shelfEl = shelfRef.current;
    if (!shelfEl) return;
    const onWheel = (e: WheelEvent) => {
      const isHorizontalIntent = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (isHorizontalIntent) {
        e.preventDefault();
        const dx = e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (Math.abs(dx) > 0.5) {
          animRef.current.jumpingToCategory = null;
          animRef.current.userScrolled = true;
          animRef.current.targetS += dx * 0.008;
        }
      }
    };
    shelfEl.addEventListener('wheel', onWheel, { passive: false });
    return () => shelfEl.removeEventListener('wheel', onWheel);
  }, []);

  const startTour = () => {
    const st = animRef.current;
    st.jumpingToCategory = null;
    st.userScrolled = true;
    st.hoverSlot = -1;
    st.targetS = st.s + 0.52;
    tourStateRef.current = { active: true, paused: false, hoverPaused: false };
    setTourPaused(false);
    setTourHoverPaused(false);
    setTourActive(true);
  };

  const pauseTour = () => {
    tourStateRef.current.paused = true;
    animRef.current.targetS = Math.round(animRef.current.s);
    setTourPaused(true);
  };

  const resumeTour = () => {
    const st = animRef.current;
    st.jumpingToCategory = null;
    st.userScrolled = true;
    st.targetS = st.s + 0.42;
    tourStateRef.current.paused = false;
    tourStateRef.current.hoverPaused = false;
    setTourHoverPaused(false);
    setTourPaused(false);
  };

  const exitTour = () => {
    tourStateRef.current = { active: false, paused: false, hoverPaused: false };
    animRef.current.targetS = Math.round(animRef.current.s);
    setTourActive(false);
    setTourPaused(false);
    setTourHoverPaused(false);
  };

  const pauseTourOnHover = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tourStateRef.current.active && !tourStateRef.current.paused && e.pointerType === 'mouse') {
      tourStateRef.current.hoverPaused = true;
      animRef.current.targetS = animRef.current.s;
      setTourHoverPaused(true);
    }
  };

  const resumeTourAfterHover = (e: React.PointerEvent<HTMLDivElement>, slotIndex: number) => {
    if (e.pointerType !== 'mouse') return;
    const nextEl = (e.relatedTarget as HTMLElement | null)?.closest?.('[data-slot]') as HTMLElement | null;
    if (nextEl && Number(nextEl.dataset.slot) === slotIndex) return;
    if (tourStateRef.current.hoverPaused) {
      tourStateRef.current.hoverPaused = false;
      setTourHoverPaused(false);
    }
  };

  const activateSlot = (slotIndex: number, isCover: boolean, pointerType?: string) => {
    const st = animRef.current;
    const tot = totalRef.current;
    const n = countRef.current;
    const currentCenter = Math.round(st.targetS);
    let u = slotIndex - currentCenter;
    while (u > tot / 2) u -= tot;
    while (u < -tot / 2) u += tot;

    // On mobile/touch during active Tour Mode: first tap on a product pauses the tour for inspection
    if (tourStateRef.current.active && !tourStateRef.current.paused && pointerType !== 'mouse') {
      tourStateRef.current.paused = true;
      setTourPaused(true);
      st.jumpingToCategory = null;
      st.userScrolled = true;
      st.targetS = u !== 0 ? currentCenter + u : Math.round(st.s);
      return;
    }

    if (isCover || u === 0) {
      if (tourStateRef.current.active) {
        tourStateRef.current.paused = true;
        setTourPaused(true);
      }
      const cv = cvElsRef.current[slotIndex];
      const p = productsRef.current[slotIndex % n];
      if (p) {
        onInspectRef.current(p.id, cv ? cv.getBoundingClientRect() : null);
      }
      return;
    }

    st.jumpingToCategory = null;
    st.userScrolled = true;
    st.targetS = currentCenter + u;
  };

  const handleShelfPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const st = animRef.current;
    const hitEl = (e.target as HTMLElement | null)?.closest('[data-slot]') as HTMLElement | null;
    const downSlot = hitEl ? Number(hitEl.dataset.slot) : -1;
    const downIsCover = hitEl?.dataset.face === 'cv';
    const downPointerType = e.pointerType;

    st.dragging = true;
    st.moved = false;
    st.dragX = e.clientX;
    st.dragStartX = e.clientX;
    st.dragStartS = st.s;

    const onWindowMove = (ev: PointerEvent) => {
      if (!st.dragging) return;
      if (ev.buttons === 0) {
        onWindowUp();
        return;
      }
      const dx = ev.clientX - st.dragStartX;
      if (!st.moved && Math.abs(dx) > 14) {
        st.moved = true;
      }
      if (st.moved) {
        if (tourStateRef.current.active && !tourStateRef.current.paused) {
          tourStateRef.current.paused = true;
          setTourPaused(true);
        }
        st.jumpingToCategory = null;
        st.userScrolled = true;
        const pxPerTape = st.ws + st.gap;
        st.s = st.dragStartS - dx / pxPerTape;
        st.targetS = st.s;
      }
    };

    const onWindowUp = () => {
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
      window.removeEventListener('blur', onWindowUp);
      if (!st.dragging) return;
      st.dragging = false;
      if (st.moved) {
        st.targetS = Math.round(st.s);
        st.moved = false;
      } else if (downSlot >= 0) {
        activateSlot(downSlot, downIsCover, downPointerType);
      }
    };

    window.addEventListener('pointermove', onWindowMove);
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
    window.addEventListener('blur', onWindowUp);
  };

  const handleHeroPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const st = animRef.current;
    const rect = heroRef.current?.getBoundingClientRect();
    if (rect) {
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      st.txTarget = clamp(nx, -1, 1);
      st.tyTarget = clamp(ny, -1, 1);
    }
  };

  const handleHeroPointerLeave = () => {
    animRef.current.hoverSlot = -1;
    animRef.current.txTarget = 0;
    animRef.current.tyTarget = 0;
    tourStateRef.current.hoverPaused = false;
    setTourHoverPaused(false);
  };

  const handlePlayClick = () => {
    const st = animRef.current;
    if (tourStateRef.current.active) {
      tourStateRef.current.paused = true;
      setTourPaused(true);
    }
    const centerSlot = ((Math.round(st.targetS) % total) + total) % total;
    const cv = cvElsRef.current[centerSlot];
    const p = orderedProducts[centerSlot % count];
    if (p) {
      st.targetS = Math.round(st.targetS);
      onInspect(p.id, cv ? cv.getBoundingClientRect() : null);
    }
  };

  return (
    <section
      id="home"
      ref={heroRef}
      className="hero-zone"
      aria-label="Interactive 3D Curved Digital Edition Shelf"
      onPointerMove={handleHeroPointerMove}
      onPointerLeave={handleHeroPointerLeave}
    >
      <div className="studio-light" aria-hidden="true" />
      <div className="studio-sweep" aria-hidden="true" />
      <div className="shelf-spotlight" aria-hidden="true" />
      <div className="shelf-ambient-motes" aria-hidden="true">
        <span className="shelf-mote m1" />
        <span className="shelf-mote m2" />
        <span className="shelf-mote m3" />
        <span className="shelf-mote m4" />
        <span className="shelf-mote m5" />
        <span className="shelf-mote m6" />
      </div>
      <div ref={probeRef} className="probe" aria-hidden="true" />

      {/* Live Announcement Banner */}
      {(announcementBanner || heroTagline) && (() => {
        const bannerText = announcementBanner || heroTagline || '';
        return (
          <div className={`hero-banner lbl text-[var(--ink)] ${editMode ? 'is-editing' : ''}`}>
            <span className="text-[var(--vermilion)] shrink-0" aria-hidden="true">●</span>
            <EditableWrapper
              active={editMode}
              label="Announcement Banner"
              badgePosition="inline"
              className="min-w-0 flex-1 flex items-center"
              onEdit={() =>
                onEditTarget?.({
                  kind: 'SITE_CONTENT',
                  field: 'announcementBanner',
                  label: 'Hero Announcement Banner',
                  value: announcementBanner || '',
                })
              }
            >
              {editMode ? (
                <span className="truncate min-w-0">{bannerText}</span>
              ) : (
                <AnnouncementMarquee text={bannerText} />
              )}
            </EditableWrapper>
          </div>
        );
      })()}

      {/* 9-Category Filter Tabs */}
      <div
        ref={tabsWrapRef}
        onScroll={updateTabsScrollFade}
        data-fade-left={tabsScrollState.left ? 'true' : 'false'}
        data-fade-right={tabsScrollState.right ? 'true' : 'false'}
        className="tabs"
        role="tablist"
        aria-label="Product Categories"
      >
        <div
          ref={tabIndRef}
          className={`tab-ind ${activeCategory === 'PREMIUM' ? 'is-premium' : ''}`}
          aria-hidden="true"
        />
        {CATEGORY_DEFINITIONS.map((cat) => (
          <button
            key={cat.id}
            ref={(el) => {
              tabBtnRefs.current[cat.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={activeCategory === cat.id}
            className={`tab lbl ${cat.id === 'PREMIUM' ? 'tab-premium' : ''} ${
              activeCategory === cat.id ? 'is-active' : ''
            }`}
            onClick={() => jumpToCategory(cat.id)}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* 3D Curved Shelf Stage */}
      <div
        ref={shelfRef}
        className="shelf"
        onPointerDown={handleShelfPointerDown}
        onPointerLeave={() => {
          animRef.current.hoverSlot = -1;
          if (tourStateRef.current.hoverPaused) {
            tourStateRef.current.hoverPaused = false;
            setTourHoverPaused(false);
          }
        }}
      >
        <div ref={stageRef} className="stage">
          {/* Curved Architectural Shelf Plinth */}
          {Array.from({ length: PLANK_COUNT }, (_, k) => (
            <div
              key={`plank-${k}`}
              ref={(el) => {
                plankElsRef.current[k] = el;
              }}
              className="plank-seg"
              aria-hidden="true"
            >
              <div
                className="plank-top"
                style={{ backgroundImage: `url("${materials.shelfDeckUrl}")` }}
              />
              <div className="plank-front" />
              <div className="plank-under" />
            </div>
          ))}

          {/* Dynamic Contact Shadows */}
          {Array.from({ length: total }, (_, slotIndex) => (
            <div
              key={`sh-${slotIndex}`}
              ref={(el) => {
                shadowElsRef.current[slotIndex] = el;
              }}
              className="shadow-slot"
              aria-hidden="true"
            >
              <div className="shadow-blob" />
              <div className="shadow-cast" />
            </div>
          ))}

          {/* Dynamic Gloss Shelf Reflections */}
          {Array.from({ length: total }, (_, slotIndex) => {
            const p = orderedProducts[slotIndex % count];
            if (!p) return null;
            const tex = textures[p.id];
            const coverSrc = p.coverImageUrl || tex?.coverUrl;
            const spineSrc = p.spineImageUrl || tex?.spineUrl;
            return (
              <div
                key={`rf-${slotIndex}`}
                ref={(el) => {
                  reflElsRef.current[slotIndex] = el;
                }}
                className="refl-slot"
                aria-hidden="true"
              >
                <div className="refl-face refl-sp">
                  <div
                    className="refl-img"
                    style={{
                      backgroundColor: p.spineImageUrl ? p.coverBgColor || '#171614' : undefined,
                      backgroundImage: spineSrc ? `url("${spineSrc}")` : undefined,
                      backgroundSize: p.spineImageUrl ? 'contain' : '100% 100%',
                      backgroundPosition: 'center',
                    }}
                  />
                </div>
                <div className="refl-face refl-cv">
                  <div
                    className="refl-img"
                    style={{
                      backgroundColor: p.coverBgColor || (p.coverImageUrl ? '#141414' : undefined),
                      backgroundImage: coverSrc ? `url("${coverSrc}")` : undefined,
                      backgroundSize: p.coverImageUrl ? 'contain' : '100% 100%',
                      backgroundPosition: 'center',
                    }}
                  />
                </div>
              </div>
            );
          })}

          {/* 6-Sided 3D Book Volumes */}
          {Array.from({ length: total }, (_, slotIndex) => {
            const p = orderedProducts[slotIndex % count];
            if (!p) return null;
            const tex = textures[p.id];
            const coverSrc = p.coverImageUrl || tex?.coverUrl;
            const spineSrc = p.spineImageUrl || tex?.spineUrl;
            return (
              <div
                key={slotIndex}
                ref={(el) => {
                  tapeElsRef.current[slotIndex] = el;
                }}
                className="tape"
              >
                <div
                  ref={(el) => {
                    spElsRef.current[slotIndex] = el;
                  }}
                  data-slot={slotIndex}
                  data-face="sp"
                  className="face sp"
                  style={{
                    backgroundColor: p.spineImageUrl ? p.coverBgColor || '#171614' : undefined,
                    backgroundImage: spineSrc ? `url("${spineSrc}")` : undefined,
                    backgroundSize: p.spineImageUrl ? 'contain' : '100% 100%',
                    backgroundPosition: 'center',
                  }}
                  onPointerEnter={(e) => {
                    animRef.current.hoverSlot = slotIndex;
                    pauseTourOnHover(e);
                  }}
                  onPointerLeave={(e) => {
                    if (animRef.current.hoverSlot === slotIndex) {
                      animRef.current.hoverSlot = -1;
                    }
                    resumeTourAfterHover(e, slotIndex);
                  }}
                />
                <div
                  ref={(el) => {
                    cvElsRef.current[slotIndex] = el;
                  }}
                  data-slot={slotIndex}
                  data-face="cv"
                  className="face cv"
                  style={{
                    backgroundColor: p.coverBgColor || (p.coverImageUrl ? '#141414' : undefined),
                    backgroundImage: coverSrc ? `url("${coverSrc}")` : undefined,
                    backgroundSize: p.coverImageUrl ? 'contain' : '100% 100%',
                    backgroundPosition: 'center',
                  }}
                  onPointerEnter={(e) => {
                    pauseTourOnHover(e);
                  }}
                  onPointerLeave={(e) => {
                    resumeTourAfterHover(e, slotIndex);
                  }}
                >
                  <div className="cv-sheen" aria-hidden="true" />
                </div>
                <div
                  ref={(el) => {
                    bkElsRef.current[slotIndex] = el;
                  }}
                  className="face bk"
                  style={{ backgroundImage: `url("${materials.backBoardUrl}")` }}
                  aria-hidden="true"
                />
                <div
                  className="face pg-back"
                  style={{ backgroundImage: `url("${materials.pageEdgeUrl}")` }}
                  aria-hidden="true"
                />
                <div
                  className="cap-top"
                  style={{ backgroundImage: `url("${materials.pageEdgeUrl}")` }}
                  aria-hidden="true"
                />
                <div
                  className="cap-bot"
                  style={{ backgroundImage: `url("${materials.pageEdgeUrl}")` }}
                  aria-hidden="true"
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Inspect Ring on Active Cover */}
      <button
        ref={playRef}
        type="button"
        className="play"
        aria-label="Inspect edition details"
        onClick={handlePlayClick}
      >
        <span className="play-inner">
          <Eye className="w-4 h-4" strokeWidth={1.6} />
        </span>
      </button>

      {/* Previous / Next Shelf Arrows */}
      <button
        type="button"
        className="arrow prev"
        aria-label="Previous edition"
        onClick={() => stepShelf(-1)}
      >
        <ArrowLeft className="w-[18px] h-[18px]" strokeWidth={1.5} />
      </button>
      <button
        type="button"
        className="arrow next"
        aria-label="Next edition"
        onClick={() => stepShelf(1)}
      >
        <ArrowRight className="w-[18px] h-[18px]" strokeWidth={1.5} />
      </button>

      {/* Masked Changing Caption */}
      <div className="caption" aria-live="polite">
        <div ref={capTitleRef} className="cap-line cap-title" />
        <div ref={capSubRef} className="cap-line cap-sub lbl" />
        <div ref={capMetaRef} className="cap-line cap-price" />
      </div>

      {/* Hero Bottom Bar — Tour Mode + Explore Full Store */}
      <div className="hero-foot">
        {!tourActive ? (
          <button
            type="button"
            className="box lbl"
            onClick={startTour}
            aria-label="Start 3D Bookshelf Tour Mode"
          >
            <Compass className="w-3.5 h-3.5 mr-1.5 text-[var(--cobalt)]" />
            <span>Tour Mode</span>
          </button>
        ) : (
          <div
            role="region"
            aria-label="Tour Mode Controls"
            className="flex flex-wrap items-center gap-1.5 bg-[var(--sheet)]/95 border border-[var(--rule)] px-2.5 py-1.5 backdrop-blur-sm"
          >
            <span className="lbl text-[9px] text-[var(--cobalt)] pr-1">
              {tourPaused
                ? 'Tour Paused'
                : tourHoverPaused
                  ? 'Paused on Hover'
                  : 'Tour Active'}
            </span>
            {tourPaused ? (
              <button
                type="button"
                onClick={resumeTour}
                className="h-6 px-2.5 bg-[var(--cobalt)] text-white border-0 lbl text-[9px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-2.5 h-2.5" />
                <span>Resume</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={pauseTour}
                className="h-6 px-2.5 bg-[var(--paper)] text-[var(--ink)] border border-[var(--rule-soft)] lbl text-[9px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Pause className="w-2.5 h-2.5" />
                <span>Pause</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePlayClick}
              className="h-6 px-2.5 bg-transparent text-[var(--ink)] border border-[var(--rule-soft)] lbl text-[9px] cursor-pointer hover:border-[var(--ink)]"
            >
              Inspect
            </button>
            <button
              type="button"
              onClick={exitTour}
              className="h-6 px-2 bg-transparent text-[var(--vermilion)] border border-[var(--vermilion)]/40 lbl text-[9px] inline-flex items-center gap-1 cursor-pointer hover:bg-[var(--vermilion)] hover:text-white"
            >
              <X className="w-2.5 h-2.5" />
              <span>Exit Tour</span>
            </button>
          </div>
        )}

        <button
          type="button"
          className="explore-btn lbl ml-auto"
          onClick={onExploreStore}
        >
          <span>Explore Full Store</span>
          <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
      </div>
    </section>
  );
};
