import type { BlockDef, BlockInstance, DropSlotTarget } from '../types/pyflow';

let idCounter = 1000;

export function createId(prefix = 'blk'): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createBlockInstance(def: BlockDef, overrides?: Partial<Record<string, string>>): BlockInstance {
  const params: Record<string, string> = {};
  for (const p of def.params) {
    params[p.key] = overrides?.[p.key] ?? p.defaultValue;
  }
  const instance: BlockInstance = {
    id: createId('blk'),
    defId: def.id,
    params,
  };
  if (def.kind === 'container') {
    instance.body = [];
    if (def.hasElif) instance.elifBranches = [];
    if (def.hasElse) instance.elseBody = [];
    if (def.hasExcept) instance.exceptBody = [];
    if (def.hasFinally) instance.finallyBody = [];
  }
  return instance;
}

export function cloneBlockSubtree(block: BlockInstance): BlockInstance {
  return {
    ...block,
    id: createId('blk'),
    params: { ...block.params },
    body: block.body?.map(cloneBlockSubtree),
    elseBody: block.elseBody?.map(cloneBlockSubtree),
    exceptBody: block.exceptBody?.map(cloneBlockSubtree),
    finallyBody: block.finallyBody?.map(cloneBlockSubtree),
    elifBranches: block.elifBranches?.map((branch) => ({
      ...branch,
      id: createId('elif'),
      body: branch.body.map(cloneBlockSubtree),
    })),
  };
}

export function findBlockById(blocks: BlockInstance[], targetId: string): BlockInstance | null {
  for (const block of blocks) {
    if (block.id === targetId) return block;
    const nestedLists: Array<BlockInstance[] | undefined> = [
      block.body,
      block.elseBody,
      block.exceptBody,
      block.finallyBody,
      ...(block.elifBranches?.map((b) => b.body) ?? []),
    ];
    for (const list of nestedLists) {
      if (!list) continue;
      const found = findBlockById(list, targetId);
      if (found) return found;
    }
  }
  return null;
}

export function containsBlockId(root: BlockInstance, searchId: string): boolean {
  if (root.id === searchId) return true;
  const nestedLists: Array<BlockInstance[] | undefined> = [
    root.body,
    root.elseBody,
    root.exceptBody,
    root.finallyBody,
    ...(root.elifBranches?.map((b) => b.body) ?? []),
  ];
  for (const list of nestedLists) {
    if (!list) continue;
    for (const child of list) {
      if (containsBlockId(child, searchId)) return true;
    }
  }
  return false;
}

export function updateBlockById(
  blocks: BlockInstance[],
  targetId: string,
  updater: (b: BlockInstance) => BlockInstance
): BlockInstance[] {
  return blocks.map((block) => {
    if (block.id === targetId) {
      return updater(block);
    }
    let changed = false;
    const next: BlockInstance = { ...block };

    if (block.body) {
      const updated = updateBlockById(block.body, targetId, updater);
      if (updated !== block.body) {
        next.body = updated;
        changed = true;
      }
    }
    if (block.elseBody) {
      const updated = updateBlockById(block.elseBody, targetId, updater);
      if (updated !== block.elseBody) {
        next.elseBody = updated;
        changed = true;
      }
    }
    if (block.exceptBody) {
      const updated = updateBlockById(block.exceptBody, targetId, updater);
      if (updated !== block.exceptBody) {
        next.exceptBody = updated;
        changed = true;
      }
    }
    if (block.finallyBody) {
      const updated = updateBlockById(block.finallyBody, targetId, updater);
      if (updated !== block.finallyBody) {
        next.finallyBody = updated;
        changed = true;
      }
    }
    if (block.elifBranches) {
      const updatedBranches = block.elifBranches.map((branch) => {
        const updatedBody = updateBlockById(branch.body, targetId, updater);
        if (updatedBody !== branch.body) {
          changed = true;
          return { ...branch, body: updatedBody };
        }
        return branch;
      });
      if (changed) next.elifBranches = updatedBranches;
    }
    return changed ? next : block;
  });
}

export function removeBlockById(
  blocks: BlockInstance[],
  targetId: string
): { blocks: BlockInstance[]; removed: BlockInstance | null } {
  let removed: BlockInstance | null = null;
  const next: BlockInstance[] = [];

  for (const block of blocks) {
    if (block.id === targetId) {
      removed = block;
      continue;
    }
    const updated = { ...block };
    if (block.body) {
      const res = removeBlockById(block.body, targetId);
      if (res.removed) removed = res.removed;
      updated.body = res.blocks;
    }
    if (block.elseBody) {
      const res = removeBlockById(block.elseBody, targetId);
      if (res.removed) removed = res.removed;
      updated.elseBody = res.blocks;
    }
    if (block.exceptBody) {
      const res = removeBlockById(block.exceptBody, targetId);
      if (res.removed) removed = res.removed;
      updated.exceptBody = res.blocks;
    }
    if (block.finallyBody) {
      const res = removeBlockById(block.finallyBody, targetId);
      if (res.removed) removed = res.removed;
      updated.finallyBody = res.blocks;
    }
    if (block.elifBranches) {
      updated.elifBranches = block.elifBranches.map((branch) => {
        const res = removeBlockById(branch.body, targetId);
        if (res.removed) removed = res.removed;
        return { ...branch, body: res.blocks };
      });
    }
    next.push(updated);
  }

  return { blocks: next, removed };
}

export function insertBlockAtTarget(
  blocks: BlockInstance[],
  blockToInsert: BlockInstance,
  target: DropSlotTarget
): BlockInstance[] {
  if (target.containerId === null || target.slot === 'root') {
    const copy = [...blocks];
    const idx = Math.max(0, Math.min(target.index, copy.length));
    copy.splice(idx, 0, blockToInsert);
    return copy;
  }

  return updateBlockById(blocks, target.containerId, (container) => {
    const next = { ...container };
    const insertInto = (arr: BlockInstance[] = []) => {
      const copy = [...arr];
      const idx = Math.max(0, Math.min(target.index, copy.length));
      copy.splice(idx, 0, blockToInsert);
      return copy;
    };

    if (target.slot === 'body') {
      next.body = insertInto(container.body);
    } else if (target.slot === 'elseBody') {
      next.elseBody = insertInto(container.elseBody);
    } else if (target.slot === 'exceptBody') {
      next.exceptBody = insertInto(container.exceptBody);
    } else if (target.slot === 'finallyBody') {
      next.finallyBody = insertInto(container.finallyBody);
    } else if (target.slot === 'elif' && target.elifId) {
      next.elifBranches = (container.elifBranches ?? []).map((br) =>
        br.id === target.elifId ? { ...br, body: insertInto(br.body) } : br
      );
    }
    return next;
  });
}

export function moveBlockToTarget(
  blocks: BlockInstance[],
  blockId: string,
  target: DropSlotTarget
): BlockInstance[] {
  const sourceBlock = findBlockById(blocks, blockId);
  if (!sourceBlock) return blocks;

  // Prevent dropping a container into itself or one of its own descendants
  if (target.containerId && containsBlockId(sourceBlock, target.containerId)) {
    return blocks;
  }

  // Adjust index when moving downward within the same parent list
  let adjustedTarget = target;
  const parentList = getListAtTarget(blocks, target);
  if (parentList) {
    const existingIndex = parentList.findIndex((b) => b.id === blockId);
    if (existingIndex !== -1 && existingIndex < target.index) {
      adjustedTarget = { ...target, index: target.index - 1 };
    }
  }

  const { blocks: without, removed } = removeBlockById(blocks, blockId);
  if (!removed) return blocks;
  return insertBlockAtTarget(without, removed, adjustedTarget);
}

function getListAtTarget(blocks: BlockInstance[], target: DropSlotTarget): BlockInstance[] | null {
  if (target.containerId === null || target.slot === 'root') return blocks;
  const container = findBlockById(blocks, target.containerId);
  if (!container) return null;
  if (target.slot === 'body') return container.body ?? [];
  if (target.slot === 'elseBody') return container.elseBody ?? [];
  if (target.slot === 'exceptBody') return container.exceptBody ?? [];
  if (target.slot === 'finallyBody') return container.finallyBody ?? [];
  if (target.slot === 'elif' && target.elifId) {
    return container.elifBranches?.find((b) => b.id === target.elifId)?.body ?? null;
  }
  return null;
}

export function countAllBlocks(blocks: BlockInstance[]): number {
  let count = 0;
  for (const b of blocks) {
    count += 1;
    if (b.body) count += countAllBlocks(b.body);
    if (b.elseBody) count += countAllBlocks(b.elseBody);
    if (b.exceptBody) count += countAllBlocks(b.exceptBody);
    if (b.finallyBody) count += countAllBlocks(b.finallyBody);
    if (b.elifBranches) {
      for (const br of b.elifBranches) {
        count += countAllBlocks(br.body);
      }
    }
  }
  return count;
}

export function collectDeclaredVariables(blocks: BlockInstance[], seed: string[] = []): string[] {
  const vars = new Set<string>(seed.filter(Boolean));
  const validIdent = /^[A-Za-z_][A-Za-z0-9_]*$/;

  const walk = (list: BlockInstance[]) => {
    for (const b of list) {
      const candidateKeys = ['name', 'target', 'listName', 'dictName', 'item'];
      for (const k of candidateKeys) {
        const val = b.params[k]?.trim();
        if (val && validIdent.test(val)) {
          if (b.defId !== 'func_def' && b.defId !== 'class_def') {
            vars.add(val);
          }
        }
      }
      if (b.body) walk(b.body);
      if (b.elseBody) walk(b.elseBody);
      if (b.exceptBody) walk(b.exceptBody);
      if (b.finallyBody) walk(b.finallyBody);
      if (b.elifBranches) {
        for (const br of b.elifBranches) walk(br.body);
      }
    }
  };
  walk(blocks);
  return Array.from(vars).sort();
}

export function findBreakpointLines(
  blocks: BlockInstance[],
  blockLineRanges: Record<string, { start: number; end: number }>
): number[] {
  const lines = new Set<number>();
  const walk = (list: BlockInstance[]) => {
    for (const b of list) {
      if (b.breakpoint && !b.disabled) {
        const range = blockLineRanges[b.id];
        if (range) lines.add(range.start);
      }
      if (b.body) walk(b.body);
      if (b.elseBody) walk(b.elseBody);
      if (b.exceptBody) walk(b.exceptBody);
      if (b.finallyBody) walk(b.finallyBody);
      if (b.elifBranches) {
        for (const br of b.elifBranches) walk(br.body);
      }
    }
  };
  walk(blocks);
  return Array.from(lines).sort((a, b) => a - b);
}

/**
 * Returns the chain of ancestor container blocks (from root down to targetId inclusive).
 * Useful for building drill-down breadcrumbs and highlighting phases containing an error.
 */
export function findAncestorChain(
  blocks: BlockInstance[],
  targetId: string
): BlockInstance[] {
  for (const block of blocks) {
    if (block.id === targetId) return [block];
    const nestedLists: Array<BlockInstance[] | undefined> = [
      block.body,
      block.elseBody,
      block.exceptBody,
      block.finallyBody,
      ...(block.elifBranches?.map((b) => b.body) ?? []),
    ];
    for (const list of nestedLists) {
      if (!list) continue;
      const sub = findAncestorChain(list, targetId);
      if (sub.length > 0) return [block, ...sub];
    }
  }
  return [];
}

