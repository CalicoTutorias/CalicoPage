"use client";

import { useEffect, useRef } from "react";
import YarnBall, { YARN_BALL_RADIUS } from "../BrandMotion/YarnBall";
import { introPath, lengthAt, scrollPath, sidePoints, yarnMargin } from "./yarnPath";
import styles from "./LandingYarn.module.css";

const INTRO_MS = 1900;
/** The ball travels at this height of the window. */
const BALL_LINE = 0.6;
/** How quickly it catches up with the scroll: smaller is lazier. */
const CATCH_UP_MS = 140;
const SAMPLE_PX = 10;
/** Below this width the hero is stacked (Landing.module.css). */
const NARROW = 1024;

const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Reads from the page where the thread has to go. */
function readRoute(root) {
  const origin = root.getBoundingClientRect();
  const width = root.clientWidth;
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top, width: r.width, height: r.height };
  };
  const centre = (el) => {
    const b = box(el);
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  };

  let rest = null;
  let heroBottom = 0;
  let stageTop = 0;
  let branch = null;
  let stepsTop = null;
  const points = [];
  const steps = [];

  for (const el of root.querySelectorAll("[data-yarn]")) {
    const kind = (width < NARROW && el.dataset.yarnNarrow) || el.dataset.yarn;
    const { left, right, top, bottom } = box(el);
    if (kind === "rest") {
      rest = centre(el);
      heroBottom = box(el.closest("section")).bottom;
      stageTop = width < NARROW ? rest.y + 70 : heroBottom - 20;
    } else if (kind === "steps") {
      const numbers = [...el.querySelectorAll("[data-yarn-step]")].map((step) => ({ el: step, ...centre(step) }));
      steps.push(...numbers);
      if (stepsTop !== null && Math.abs(top - stepsTop) < 40) {
        // Second list beside the first one: it gets a thread of its own.
        branch = numbers;
      } else {
        // Down the margin until the title is over, unless it is already there.
        const x = Math.min(points.at(-1)?.x ?? width, yarnMargin(width, left).far);
        if (points.at(-1)?.x !== x) points.push({ x, y: top - 24 });
        points.push({ x, y: box(el.firstElementChild).bottom }, ...numbers, { x: numbers.at(-1).x, y: bottom - 8 });
      }
      stepsTop = top;
    } else if (kind === "end") {
      // Leaves the margin with room to reach the cat.
      const end = centre(el);
      while (points.at(-1)?.y > end.y - 140) points.pop();
      points.push(end);
    } else {
      points.push(...sidePoints({ side: kind, top, bottom, width, room: kind === "left" ? left : width - right }));
    }
  }
  return { width, height: root.scrollHeight, heroBottom, stageTop, rest, points, branch, steps };
}

/**
 * The ball of yarn of the landing: rolls into the hero and then unrolls its
 * thread as the page is scrolled, through the numbers of the three steps and
 * down to the cat of the closing section. What is drawn stays drawn.
 *
 * The page says where it goes with `data-yarn`: "rest", "left", "right",
 * "steps" (with [data-yarn-step] inside) and "end"; `data-yarn-narrow` replaces
 * the side on narrow screens. Each step, and the element
 * marked [data-yarn-finale], gets `data-reached` when the ball passes.
 * With reduced motion the whole thread is simply there.
 */
export default function LandingYarn({ rootRef }) {
  const svgRef = useRef(null);
  const threadRef = useRef(null);
  const branchRef = useRef(null);
  const ballRef = useRef(null);
  const gradientRef = useRef(null);

  useEffect(() => {
    const root = rootRef.current;
    const thread = threadRef.current;
    if (!root || !thread?.getTotalLength || typeof ResizeObserver === "undefined") return undefined;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finale = root.querySelector("[data-yarn-finale]");
    let route;
    let samples;
    let introLength = 0;
    let total = 0;
    let length = 0;
    let deepest = 0;
    let introStart = null;
    let introDone = still;
    let lastFrame = 0;
    let frame = 0;

    const tipHeight = () => thread.getPointAtLength(length).y;

    const draw = () => {
      // Leaving the page removes the drawing before the last frame is cancelled.
      if (!ballRef.current || !branchRef.current) return;
      const tip = thread.getPointAtLength(length);
      const size = route.width < 640 ? 0.75 : 1.1;
      const turn = (length / (YARN_BALL_RADIUS * size)) * (180 / Math.PI);
      thread.style.strokeDasharray = `${total}`;
      thread.style.strokeDashoffset = `${total - length}`;
      ballRef.current.setAttribute("transform", `translate(${tip.x} ${tip.y}) rotate(${turn}) scale(${size})`);

      ballRef.current.toggleAttribute("data-out", tip.y > route.stageTop);

      if (length <= introLength) return;
      for (const step of route.steps) {
        if (tip.y >= step.y - 2) step.el.dataset.reached = "";
      }
      if (route.branch) {
        const [first] = route.branch;
        const last = route.branch.at(-1);
        const drawn = Math.min(1, Math.max(0, (tip.y - first.y) / (last.y - first.y)));
        branchRef.current.style.strokeDashoffset = `${1 - drawn}`;
      }
      if (finale && length >= total - 1) finale.dataset.reached = "";
    };

    /** How far the thread should be for the current scroll. */
    const goal = () => {
      const top = root.getBoundingClientRect().top;
      const atTheEnd = window.innerHeight - top >= route.height - 8;
      deepest = Math.max(deepest, atTheEnd ? route.height : window.innerHeight * BALL_LINE - top);
      // The ball waits in the hero until the page is scrolled.
      return top > -8 && deepest < route.heroBottom ? introLength : lengthAt(samples, deepest);
    };

    const step = (now) => {
      frame = 0;
      const elapsed = Math.min(64, now - lastFrame || 16);
      lastFrame = now;
      if (!introDone) {
        introStart ??= now;
        const t = Math.min(1, (now - introStart) / INTRO_MS);
        length = introLength * easeInOut(t);
        introDone = t === 1;
        draw();
        schedule();
        return;
      }
      const missing = goal() - length;
      if (missing <= 0.5) return;
      length += missing * (1 - Math.exp(-elapsed / CATCH_UP_MS));
      if (missing < 1.5) length += missing;
      length = Math.min(length, total);
      draw();
      schedule();
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(step);
    };

    const measure = () => {
      const height = samples && length > introLength ? tipHeight() : null;
      if (!svgRef.current || !gradientRef.current || !branchRef.current) return;
      route = readRoute(root);
      if (!route.rest) return;
      svgRef.current.setAttribute("viewBox", `0 0 ${route.width} ${route.height}`);
      svgRef.current.style.height = `${route.height}px`;
      gradientRef.current.setAttribute("y1", route.stageTop - 50);
      gradientRef.current.setAttribute("y2", route.stageTop);

      const intro = introPath(route.rest);
      thread.setAttribute("d", intro);
      introLength = thread.getTotalLength();
      thread.setAttribute("d", intro + scrollPath(route.rest, route.points, { rolling: true }));
      total = thread.getTotalLength();
      samples = [];
      for (let at = introLength; at < total; at += SAMPLE_PX) samples.push({ y: thread.getPointAtLength(at).y, length: at });
      samples.push({ y: thread.getPointAtLength(total).y, length: total });

      const { branch } = route;
      branchRef.current.setAttribute(
        "d",
        branch ? `M ${branch[0].x} ${branch[0].y}${scrollPath(branch[0], branch.slice(1))}` : "",
      );

      if (still) length = total;
      else if (height !== null) length = lengthAt(samples, height);
      else if (introDone) length = introLength;
      draw();
      schedule();
    };

    root.dataset.yarnOn = "";
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    if (!still) window.addEventListener("scroll", schedule, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
      delete root.dataset.yarnOn;
    };
  }, [rootRef]);

  return (
    <svg ref={svgRef} className={styles.yarn} aria-hidden="true">
      <defs>
        {/* White over the orange of the hero, orange from there on. */}
        <linearGradient ref={gradientRef} id="landing-yarn" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--calico-white)" />
          <stop offset="1" style={{ stopColor: "var(--calico-orange)" }} />
        </linearGradient>
      </defs>
      <path ref={branchRef} className={styles.branch} pathLength="1" strokeDasharray="1 1" strokeDashoffset="1" />
      <path ref={threadRef} className={styles.thread} stroke="url(#landing-yarn)" />
      <g ref={ballRef} transform="translate(-60 0)">
        <YarnBall className={styles.ball} fill="currentColor" />
      </g>
    </svg>
  );
}
