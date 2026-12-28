import { deleteOwnAccount,resumeDeleteCleanup } from '../src/auth/deleteAccount';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const owner={userId:a,kind:'account' as const,recoveryCode:null,providers:['password' as const]};
const mockInfo=jest.fn(),mockHasStored=jest.fn(),mockDelete=jest.fn(),mockReset=jest.fn(),mockAccount=jest.fn(),mockChat=jest.fn();
const mockPrepare=jest.fn(),mockResume=jest.fn(),mockOwners=jest.fn(),mockCredentialOwners=jest.fn(),mockMarkLearning=jest.fn(),mockMarkCredential=jest.fn(),mockPending=jest.fn(),mockMarker=jest.fn();
jest.mock('@react-native-async-storage/async-storage',()=>({getItem:jest.fn()}));
jest.mock('../src/auth/session',()=>({session:{info:()=>mockInfo(),hasStoredOwner:(...a:unknown[])=>mockHasStored(...a),deleteAccount:(...a:unknown[])=>mockDelete(...a)}}));
jest.mock('../src/auth/localAccountData',()=>({clearLocalAccountData:(...a:unknown[])=>mockAccount(...a)}));
jest.mock('../src/chat/historyStore',()=>({clearLocalChatHistory:(...a:unknown[])=>mockChat(...a)}));
jest.mock('../src/sync/syncEngine',()=>({
 resetLocalSync:(...a:unknown[])=>mockReset(...a),
}));
jest.mock('../src/auth/ownerDeletionCleanup',()=>({
 prepareOwnerDeletion:(...a:unknown[])=>mockPrepare(...a),resumeOwnerDeletionCleanup:()=>mockResume(),
 pendingOwnerLearningCleanup:()=>mockOwners(),pendingOwnerCredentialCleanup:()=>mockCredentialOwners(),markOwnerLearningCleanup:(...a:unknown[])=>mockMarkLearning(...a),
 markOwnerCredentialCleared:(...a:unknown[])=>mockMarkCredential(...a),hasConfirmedOwnerDeletionPending:()=>mockPending(),
}));
jest.mock('../src/auth/ownerDeletionMarker',()=>({readOwnerDeletionMarker:(...a:unknown[])=>mockMarker(...a)}));
beforeEach(()=>{
 jest.resetAllMocks();mockInfo.mockResolvedValue(owner);mockDelete.mockResolvedValue({deleteAt:null});mockPrepare.mockResolvedValue(undefined);
 mockResume.mockResolvedValue(undefined);mockOwners.mockResolvedValue([]);mockCredentialOwners.mockResolvedValue([]);mockHasStored.mockResolvedValue(false);mockMarkLearning.mockResolvedValue(undefined);mockMarkCredential.mockResolvedValue(undefined);
 mockPending.mockResolvedValue(false);mockMarker.mockResolvedValue(null);
 mockReset.mockImplementation(async(task,all)=>{await task?.();await all?.();});
});
test('startup without actual confirmed owner markers never clears local data, even if auth absent/reset',async()=>{
 mockInfo.mockRejectedValueOnce(Object.assign(Error('secure reset'),{code:'E_SECURE_STORAGE_RESET'}));
 await resumeDeleteCleanup();expect(mockReset).not.toHaveBeenCalled();expect(mockChat).not.toHaveBeenCalled();
 expect(mockInfo).not.toHaveBeenCalled();
});
test('prepared/old unknown markers are not confirmed cleanup authority',async()=>{
 // The receipt scanner returns no CONFIRMED owners; old pre-request flags are
 // intentionally not consumed. No session probe/fallback generic wipe.
 await resumeDeleteCleanup();
 expect(mockReset).not.toHaveBeenCalled();expect(mockAccount).not.toHaveBeenCalled();
});
test('resume exact confirmed owner uses scoped fallback; other current owner data stays untouched',async()=>{
 mockOwners.mockResolvedValueOnce([a]);
 mockReset.mockImplementationOnce(async(_task,_all,scope)=>{expect(scope.ownerId).toBe(a);await scope.clearOwnerOnly();});
 mockInfo.mockResolvedValue({...owner,userId:b});await resumeDeleteCleanup();
 expect(mockChat).toHaveBeenCalledWith(a);expect(mockAccount).not.toHaveBeenCalled();expect(mockMarkLearning).toHaveBeenCalledWith(a);
 expect(mockInfo).not.toHaveBeenCalled();
});
test('private cleanup failure is not reported as complete, but known learner scope can safely be processed',async()=>{
 mockResume.mockRejectedValueOnce(Error('native receipt incomplete'));mockOwners.mockResolvedValueOnce([a]);
 await expect(resumeDeleteCleanup()).rejects.toMatchObject({code:'account_deleted_local_cleanup'});
 expect(mockAccount).toHaveBeenCalledWith(a);expect(mockMarkLearning).toHaveBeenCalledWith(a);
});
test('no owner or changed selected owner cannot call delete endpoint or clear data',async()=>{
 await expect(deleteOwnAccount(null,'now')).rejects.toThrow('owner-deletion-unconfirmed');
 mockInfo.mockResolvedValueOnce({...owner,userId:b});
 await expect(deleteOwnAccount(owner,'grace')).rejects.toThrow('session-changed');
 expect(mockPrepare).not.toHaveBeenCalled();expect(mockDelete).not.toHaveBeenCalled();expect(mockAccount).not.toHaveBeenCalled();
});
test('network or ordinary 401 failure never marks confirmed cleanup or wipes local data',async()=>{
 for(const code of ['offline','invalid_token']){
  mockDelete.mockRejectedValueOnce(Object.assign(Error(code),{code}));
  await expect(deleteOwnAccount(owner,'now')).rejects.toThrow(code);
 }
 expect(mockPrepare).toHaveBeenCalledTimes(2);expect(mockMarkLearning).not.toHaveBeenCalled();expect(mockMarkCredential).not.toHaveBeenCalled();
 expect(mockAccount).not.toHaveBeenCalled();
});
test('real shared success uses exact selected owner and marks cleanup only afterward',async()=>{
 const order:string[]=[];
 mockPrepare.mockImplementationOnce(async()=>{order.push('prepared');});
 mockDelete.mockImplementationOnce(async()=>{order.push('server-ack');return {deleteAt:null};});
 mockAccount.mockImplementationOnce(async()=>{order.push('learning');});
 await deleteOwnAccount(owner,'now');
 expect(mockDelete).toHaveBeenCalledWith('now',{userId:a,kind:'account'});
 expect(order).toEqual(['prepared','server-ack','learning']);
 expect(mockMarkCredential).toHaveBeenCalledWith(a);expect(mockMarkLearning).toHaveBeenCalledWith(a);
});
test('actual remote account_deleted requires confirmed owner marker; same code without marker cannot infer cleanup',async()=>{
 mockDelete.mockRejectedValueOnce(Object.assign(Error('remote'),{code:'account_deleted'}));
 mockMarker.mockResolvedValueOnce({phase:'confirmed',privateCleared:true}).mockResolvedValueOnce(null);
 await deleteOwnAccount(owner,'now');
 expect(mockMarkLearning).toHaveBeenCalledWith(a);expect(mockMarkCredential).toHaveBeenCalledWith(a);
 mockMarkLearning.mockClear();mockAccount.mockClear();
 mockDelete.mockRejectedValueOnce(Object.assign(Error('not proved'),{code:'account_deleted'}));mockMarker.mockResolvedValueOnce(null);
 await expect(deleteOwnAccount(owner,'now')).rejects.toThrow('not proved');expect(mockAccount).not.toHaveBeenCalled();
 expect(mockMarkLearning).not.toHaveBeenCalled();
});
test('server-confirmed local cleanup incomplete is honest and never touches some other owner',async()=>{
 mockDelete.mockResolvedValueOnce({deleteAt:null,localCleanupPending:true});
 await expect(deleteOwnAccount(owner,'now')).rejects.toMatchObject({code:'account_deleted_local_cleanup'});
 expect(mockAccount).toHaveBeenCalledWith(a);expect(mockMarkLearning).toHaveBeenCalledWith(a);
 mockAccount.mockRejectedValueOnce(Error('local storage failed'));
 await expect(deleteOwnAccount(owner,'now')).rejects.toMatchObject({code:'account_deleted_local_cleanup'});
});

test('resume only durably confirmed exact owner absence can close credential marker after crash',async()=>{
 mockCredentialOwners.mockResolvedValueOnce([a]);mockHasStored.mockResolvedValueOnce(false);
 await resumeDeleteCleanup();expect(mockHasStored).toHaveBeenCalledWith(a);expect(mockMarkCredential).toHaveBeenCalledWith(a);
 mockMarkCredential.mockClear();
 mockCredentialOwners.mockResolvedValueOnce([a]);mockHasStored.mockResolvedValueOnce(true);
 await expect(resumeDeleteCleanup()).rejects.toMatchObject({code:'account_deleted_local_cleanup'});
 expect(mockMarkCredential).not.toHaveBeenCalled();
});
