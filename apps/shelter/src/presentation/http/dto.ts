import { fromAge } from '@lazo/protocol';
import type { PersonDescriptor } from '@lazo/match';
import type { QueueItem } from '../../application/staff-queue.ts';
import type { Resident } from '../../domain/resident.ts';

/** JSON shapes for the staff console. Never sent to the public API. */
export function personDto(person: PersonDescriptor) {
  return { ...person, age: person.age === undefined ? undefined : fromAge(person.age) };
}

export function residentDto(resident: Resident) {
  return {
    id: resident.id,
    person: personDto(resident.person),
    findability: resident.findability,
    presence: resident.presence,
    registeredAt: resident.registeredAt.toISOString(),
    updatedAt: resident.updatedAt.toISOString(),
  };
}

export function queueItemDto(item: QueueItem, residentsById: ReadonlyMap<string, Resident>) {
  const { request } = item;
  return {
    id: request.id,
    code: request.code,
    state: request.state,
    sought: personDto(request.sought),
    seeker: request.seeker,
    residentId: request.residentId,
    createdAt: request.createdAt.toISOString(),
    suggestions: item.suggestions.map((s) => {
      const resident = residentsById.get(s.residentId);
      return {
        residentId: s.residentId,
        band: s.band,
        score: s.score,
        reasons: s.reasons,
        familyPick: s.residentId === request.suggestedResidentId,
        person: resident === undefined ? undefined : personDto(resident.person),
        findability: resident?.findability,
      };
    }),
  };
}
