import { useEffect, useSyncExternalStore } from 'react';
import { AvailabilityService } from '../services/core/AvailabilityService';
import { TutorOnboardingService } from '../services/core/TutorOnboardingService';
import { isHiddenFromStudents } from '@/shared/availability/listing-visibility';
import { missesRequiredStep } from '@/shared/tutors/onboarding';

/**
 * What the tutor still has to set up: their first steps and whether students
 * find them. The dot on "Inicio" (Header) and the tutor home read the same
 * copy, so they never disagree and each visit asks the server once.
 */

const EMPTY = Object.freeze({ uid: null, loaded: false, onboarding: null, availability: null, needsAttention: false });

let state = EMPTY;
let request = null; // the last one sent: { uid, promise }
const listeners = new Set();

function update(changes) {
  const next = { ...state, ...changes };
  next.needsAttention = isHiddenFromStudents(next.availability) || missesRequiredStep(next.onboarding);
  state = next;
  listeners.forEach((listener) => listener());
}

/** Reads it again. `fresh`: something was just saved, so an answer on its way is already old. */
export function refreshTutorSetup(uid, { fresh = false } = {}) {
  if (state.uid !== uid) update({ ...EMPTY, uid });
  if (request?.uid === uid && !fresh) return request.promise;

  const current = { uid };
  request = current;
  current.promise = Promise.all([
    TutorOnboardingService.getMine().catch(() => null),
    AvailabilityService.getMyAvailabilityStatus().catch(() => null),
  ]).then(([onboarding, availability]) => {
    if (request !== current) return;
    request = null;
    // Null is a failed read: what was known before is better than nothing.
    update({
      loaded: true,
      onboarding: onboarding ?? state.onboarding,
      availability: availability ?? state.availability,
    });
  });
  return current.promise;
}

/** The steps as the server answered after checking one off. */
export function setTutorOnboarding(onboarding) {
  update({ onboarding });
}

const onSaved = () => {
  if (state.uid) refreshTutorSetup(state.uid, { fresh: true });
};

function subscribe(listener) {
  if (listeners.size === 0) window.addEventListener('availability-updated', onSaved);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('availability-updated', onSaved);
  };
}

/**
 * @param {string|null|undefined} uid the tutor; without one nothing is read
 * @returns {{ loaded: boolean, onboarding: object|null, availability: object|null, needsAttention: boolean }}
 *   `onboarding` and `availability` are null while loading or if they fail
 */
export function useTutorSetup(uid) {
  const snapshot = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  useEffect(() => {
    if (uid) refreshTutorSetup(uid);
  }, [uid]);
  return uid && snapshot.uid === uid ? snapshot : EMPTY;
}
