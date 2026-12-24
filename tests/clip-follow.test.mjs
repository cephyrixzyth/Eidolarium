import test from 'node:test';
import assert from 'node:assert/strict';
import { createClipFollower } from '../clip-follow.js';

function rig({ refuse = false } = {}) {
  let ms = 0;
  const video = {
    currentTime: 0,
    playbackRate: 1,
    paused: true,
    play() {
      if (refuse) return Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
    },
  };
  let left = 0;
  const follower = createClipFollower(video, { now: () => ms, onLeft: () => left++ });
  // One picture later; the clip goes on by itself while it plays.
  const step = (target, wait = 1000 / 60) => {
    ms += wait;
    if (!video.paused) video.currentTime += (wait / 1000) * video.playbackRate;
    const seek = follower.follow(target);
    if (seek) video.currentTime = target;
    return seek;
  };
  return { video, follower, step, left: () => left, wait: (n) => (ms += n) };
}

test('a clip plays by itself while the clock runs evenly, at the clock’s speed', () => {
  for (const speed of [0.5, 1, 2]) {
    const { video, follower, step } = rig();
    let seeks = 0;
    for (let i = 1; i <= 300; i++) seeks += step((i / 60) * speed);
    assert.ok(follower.playing);
    assert.ok(seeks <= 5, speed + ': ' + seeks + ' seeks');
    assert.ok(Math.abs(video.currentTime - 5 * speed) < 0.03, speed + ': at ' + video.currentTime);
    follower.stop();
    assert.ok(video.paused);
  }
});

test('a jump and a loop are sought, and the clip plays on after a loop', () => {
  const { video, follower, step } = rig();
  for (let i = 1; i <= 60; i++) step(i / 60);
  assert.equal(step(0), true);
  assert.ok(follower.playing);
  assert.equal(step(1 / 60), false);
  assert.equal(step(4), true);
  assert.equal(video.currentTime, 4);
  assert.equal(follower.playing, false);
});

test('a pause stops the clip and asks for the exact picture', () => {
  const { video, follower, step } = rig();
  for (let i = 1; i <= 60; i++) step(i / 60);
  assert.equal(step(1), false); // Two looks at the same moment are no pause yet.
  for (let i = 0; i < 6; i++) step(1);
  assert.equal(follower.playing, false);
  assert.ok(video.paused);
  assert.equal(video.currentTime, 1);
});

test('single pictures, very fast clips and clips run backwards are sought', () => {
  for (const speed of [30, -1]) {
    const { follower, step } = rig();
    for (let i = 1; i <= 60; i++) assert.equal(step(100 + (i / 60) * speed), true);
    assert.equal(follower.playing, false);
  }
  const { follower, step } = rig();
  for (let i = 1; i <= 20; i++) assert.equal(step(i / 60, 0), true); // All drawn at once.
  assert.equal(follower.playing, false);
});

test('a clip nobody shows any more stops', async () => {
  const { video, step, left, wait } = rig();
  for (let i = 1; i <= 30; i++) step(i / 60);
  wait(1000);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(video.paused);
  assert.equal(left(), 1);
});

test('a browser that will not play the clip gets seeks', async () => {
  const { follower, step } = rig({ refuse: true });
  for (let i = 1; i <= 10; i++) step(i / 60);
  await new Promise((r) => setTimeout(r));
  assert.equal(step(11 / 60), true);
  assert.equal(follower.playing, false);
});
