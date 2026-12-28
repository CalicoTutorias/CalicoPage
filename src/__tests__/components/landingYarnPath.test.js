import { introPath, lengthAt, scrollPath, sidePoints, yarnMargin } from '@/app/components/Landing/yarnPath';

/** End point of every curve of a path. */
const ends = (d) => [...d.matchAll(/C \S+ \S+ \S+ \S+ (\S+) (\S+)/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));

it.each([[360, 16], [390, 16], [1024, 32], [1440, 240], [2560, 800]])('test_should_keep_the_thread_beside_the_content_at_%ipx', (width, room) => {
  for (const side of ['left', 'right']) {
    const points = sidePoints({ side, top: 100, bottom: 1400, width, room });
    expect(points[0].y).toBeGreaterThan(100);
    expect(points.at(-1).y).toBeLessThan(1400);
    points.forEach((p) => {
      const fromEdge = side === 'left' ? p.x : width - p.x;
      expect(fromEdge).toBeGreaterThan(0);
      expect(fromEdge).toBeLessThan(Math.max(room, 24));
    });
  }
});

it('test_should_never_run_straight_along_a_margin', () => {
  const { near, far } = yarnMargin(1440, 240);
  const points = sidePoints({ side: 'left', top: 0, bottom: 1500, width: 1440, room: 240 });
  points.slice(1).forEach((p, i) => expect(Math.abs(p.x - points[i].x)).toBeCloseTo(far - near));
});

it('test_should_pass_every_point_going_straight_down_so_no_corner_shows', () => {
  const d = scrollPath({ x: 20, y: 0 }, [{ x: 900, y: 300 }, { x: 860, y: 500 }, { x: 40, y: 800 }]);
  const curves = [...d.matchAll(/C (\S+) \S+ (\S+) \S+ (\S+) \S+/g)].map((m) => m.slice(1).map(Number));
  curves.forEach(([, arriving, end], i) => {
    expect(arriving).toBe(end);
    if (curves[i + 1]) expect(curves[i + 1][0]).toBe(end);
  });
});

it('test_should_never_go_up_so_each_scroll_position_has_one_spot', () => {
  const d = scrollPath({ x: 600, y: 700 }, [{ x: 60, y: 850 }, { x: 60, y: 820 }, { x: 60, y: 1200 }, { x: 900, y: 1201 }, { x: 900, y: 1500 }], { rolling: true });
  const heights = ends(d).map((p) => p.y);
  expect(heights).toEqual([...heights].sort((a, b) => a - b));
  expect(heights).not.toContain(820);
  expect(ends(d).at(-1)).toEqual({ x: 900, y: 1500 });
});

it('test_should_turn_around_before_going_back_to_the_left', () => {
  const start = { x: 600, y: 700 };
  expect(ends(scrollPath(start, [{ x: 60, y: 850 }], { rolling: true }))).toHaveLength(2);
  expect(ends(scrollPath(start, [{ x: 900, y: 850 }], { rolling: true }))).toHaveLength(1);
});

it('test_should_end_the_intro_where_the_ball_rests', () => {
  expect(introPath({ x: 640, y: 680 })).toMatch(/ 640 680$/);
});

it('test_should_read_the_length_between_samples', () => {
  const samples = [{ y: 100, length: 0 }, { y: 200, length: 150 }, { y: 300, length: 250 }];
  expect(lengthAt(samples, 50)).toBe(0);
  expect(lengthAt(samples, 150)).toBe(75);
  expect(lengthAt(samples, 300)).toBe(250);
  expect(lengthAt(samples, 999)).toBe(250);
});
