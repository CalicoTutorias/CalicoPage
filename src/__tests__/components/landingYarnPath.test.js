import { introPath, lengthAt, scrollPath, sidePoints, yarnMargin } from '@/app/components/Landing/yarnPath';

/** End point of every curve of a path. */
const ends = (d) => [...d.matchAll(/C \S+ \S+ \S+ \S+ (\S+) (\S+)/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));

it.each([360, 390, 1024, 1440, 2560])('test_should_keep_the_thread_inside_the_page_at_%ipx', (width) => {
  const { x, sway } = yarnMargin(width);
  expect(x - sway / 2).toBeGreaterThan(0);
  for (const side of ['left', 'right']) {
    const points = sidePoints({ side, top: 100, bottom: 1400, width });
    expect(points[0].y).toBe(100);
    expect(points.at(-1).y).toBe(1400);
    points.forEach((p) => expect(side === 'left' ? p.x < width / 4 : p.x > (width * 3) / 4).toBe(true));
  }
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
