import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_STORAGE_KEY, type AuthSession, type UserChange } from '@vietlearning/api-client/session';
import { ChatOwnerScope, type ChatOwner } from './chatOwnerScope';

function makeAuth(initial: ChatOwner | null) {
  let owner = initial;
  const listeners = new Set<(event: UserChange)=>void>();
  const ending = new Set<()=>Promise<void>>();
  const write = () => owner
    ? localStorage.setItem(AUTH_STORAGE_KEY,JSON.stringify({...owner,refreshToken:'synthetic-test'}))
    : localStorage.removeItem(AUTH_STORAGE_KEY);
  write();
  const switchOwner = (next: ChatOwner|null, reason: UserChange['reason']) => {
    owner=next;write();for(const cb of listeners)cb({reason,userId:next?.userId??null});
  };
  const getToken=vi.fn(async()=>{switchOwner({userId:'fresh-guest',kind:'guest'},'guest');return 'guest-fixture-token';});
  const getUserToken=vi.fn(async(expected:ChatOwner,rejected?:string)=>`${expected.userId}:${rejected?'fresh':'initial'}`);
  const auth={
    info:async()=>owner?{...owner,recoveryCode:null,providers:[]}:null,
    blockedReason:()=>null,getToken,getUserToken,
    onUserChange:(cb:(event:UserChange)=>void)=>{listeners.add(cb);return()=>listeners.delete(cb);},
    onBeforeEnd:(cb:()=>Promise<void>)=>{ending.add(cb);return()=>ending.delete(cb);},
  } as unknown as AuthSession;
  return {auth,switchOwner,setOwnerSilently:(next:ChatOwner|null)=>{owner=next;write();},getToken,getUserToken,beforeEnd:async()=>{for(const cb of ending) await cb();}};
}
const tick=()=>Promise.resolve().then(()=>Promise.resolve());
const A={userId:'owner-a',kind:'account'} as const;
const B={userId:'owner-b',kind:'account'} as const;
afterEach(()=>localStorage.removeItem(AUTH_STORAGE_KEY));

describe('owner scope uses real identity binding interface, not default tokens',()=>{
  it('same-owner retry gets rejected token argument, A→B invalidates old generation',async()=>{
    const f=makeAuth(A);const scope=new ChatOwnerScope(f.auth);const close=scope.start();
    try{
      await tick();
      const lease=await scope.acquire(scope.snapshot().revision);
      expect(await scope.token(lease,new AbortController().signal)()).toBe('owner-a:initial');
      expect(await scope.token(lease,new AbortController().signal)('owner-a:initial')).toBe('owner-a:fresh');
      f.switchOwner(B,'signed-in');
      await tick();
      expect(lease.signal.aborted).toBe(true);
      await expect(scope.token(lease,new AbortController().signal)('A')).rejects.toThrow();
      expect(f.getUserToken.mock.calls.every(([owner])=>owner.userId==='owner-a')).toBe(true);
      const next=await scope.acquire(scope.snapshot().revision);
      expect(next.userId).toBe(B.userId);
      expect(await scope.token(next,new AbortController().signal)()).toBe('owner-b:initial');
    }finally{close();}
  });
  it('storage owner changes before event delivery cannot reuse old bearer',async()=>{
    const f=makeAuth(A);const scope=new ChatOwnerScope(f.auth);const close=scope.start();
    try{
      const lease=await scope.acquire(scope.snapshot().revision);
      localStorage.setItem(AUTH_STORAGE_KEY,JSON.stringify({...B,refreshToken:'synthetic-test'}));
      expect(scope.current(lease)).toBe(false);
      await expect(scope.token(lease,new AbortController().signal)()).rejects.toThrow();
      expect(f.getUserToken).not.toHaveBeenCalled();
    }finally{close();}
  });
  it('view without owner is read-only, explicit new guest must match actual guest event',async()=>{
    const f=makeAuth(null);const scope=new ChatOwnerScope(f.auth);const close=scope.start();
    try{
      await tick();
      expect(scope.snapshot().owner).toBeNull();
      expect(f.getToken).not.toHaveBeenCalled();
      const lease=await scope.acquire(scope.snapshot().revision);
      expect(lease.userId).toBe('fresh-guest');
      expect(lease.kind).toBe('guest');
      expect(f.getToken).toHaveBeenCalledTimes(1);
    }finally{close();}
  });
  it('concurrent actual account sign-in cannot silently attach to first lazy guest attempt',async()=>{
    const f=makeAuth(null);const scope=new ChatOwnerScope(f.auth);const close=scope.start();
    try{
      f.getToken.mockImplementationOnce(async()=>{f.switchOwner(B,'signed-in');return 'replacement-token';});
      await tick();
      await expect(scope.acquire(scope.snapshot().revision)).rejects.toThrow();
      expect(f.getUserToken).not.toHaveBeenCalled();
    }finally{close();}
  });
  it('before-end aborts even before session storage changes',async()=>{
    const f=makeAuth(A);const scope=new ChatOwnerScope(f.auth);const close=scope.start();
    try{
      const lease=await scope.acquire(scope.snapshot().revision);
      await f.beforeEnd();
      expect(lease.signal.aborted).toBe(true);
      await expect(scope.token(lease,new AbortController().signal)()).rejects.toThrow();
      expect(f.getUserToken).not.toHaveBeenCalled();
    }finally{close();}
  });
  it('a genuine first guest created by another same-session feature keeps the empty generation, without implicit guest creation',async()=>{
    const f=makeAuth(null);const scope=new ChatOwnerScope(f.auth);const close=scope.start();
    try{
      await tick();const revision=scope.snapshot().revision;expect(scope.snapshot().owner).toBeNull();
      f.switchOwner({userId:'external-guest',kind:'guest'},'guest');
      await tick();await tick();
      expect(scope.snapshot().owner).toEqual({userId:'external-guest',kind:'guest'});
      expect(scope.snapshot().revision).toBe(revision);
      const lease=await scope.acquire(revision);expect(lease.userId).toBe('external-guest');
      expect(f.getToken).not.toHaveBeenCalled();
    }finally{close();}
  });
  it('non-guest identity on a guest event cannot attach to the old empty generation',async()=>{
    const f=makeAuth(null);const scope=new ChatOwnerScope(f.auth);const close=scope.start();
    try{
      await tick();const revision=scope.snapshot().revision;
      f.switchOwner(B,'guest');
      await tick();await tick();
      expect(scope.snapshot().revision).not.toBe(revision);
      await expect(scope.acquire(revision)).rejects.toThrow();
      expect(f.getToken).not.toHaveBeenCalled();
    }finally{close();}
  });
  it('same-session first guest immediately replaced by actual sign-in cannot reuse old blank generation',async()=>{
    const f=makeAuth(null);const scope=new ChatOwnerScope(f.auth);const close=scope.start();
    try{
      await tick();const revision=scope.snapshot().revision;
      f.switchOwner({userId:'external-guest',kind:'guest'},'guest');
      f.switchOwner(B,'signed-in');
      await tick();await tick();
      expect(scope.snapshot().revision).not.toBe(revision);
      await expect(scope.acquire(revision)).rejects.toThrow();
      const lease=await scope.acquire(scope.snapshot().revision);expect(lease.userId).toBe(B.userId);
    }finally{close();}
  });
  it('a new guest event with an already bound owner aborts the old lease and starts another generation',async()=>{
    const f=makeAuth(A);const scope=new ChatOwnerScope(f.auth);const close=scope.start();
    try{
      const old=await scope.acquire(scope.snapshot().revision);
      f.switchOwner({userId:'external-guest',kind:'guest'},'guest');await tick();
      expect(old.signal.aborted).toBe(true);expect(scope.snapshot().revision).not.toBe(old.revision);
      await expect(scope.token(old,new AbortController().signal)()).rejects.toThrow();
    }finally{close();}
  });

  it('unobserved identity persisted before a cross-tab event cannot adopt an old unowned draft generation',async()=>{
    const f=makeAuth(null);const scope=new ChatOwnerScope(f.auth);const close=scope.start();
    try{
      await tick();const revision=scope.snapshot().revision;expect(scope.snapshot().ready).toBe(true);
      f.setOwnerSilently(B);
      await expect(scope.acquire(revision)).rejects.toThrow();
      expect(scope.snapshot().revision).not.toBe(revision);
      expect(f.getToken).not.toHaveBeenCalled();expect(f.getUserToken).not.toHaveBeenCalled();
    }finally{close();}
  });

});
