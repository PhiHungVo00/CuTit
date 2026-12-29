// Actual signed package upgrade; intentionally refuses every non-disposable emulator and app ID.
import {execFileSync} from 'node:child_process';
import {existsSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
const FIXTURE='vn.edu.uit.becutit.migrationfixture';
const TEST=`${FIXTURE}.test`;
const RUNNER=`${TEST}/androidx.test.runner.AndroidJUnitRunner`;
const CLASS='vn.edu.uit.becutit.rn.migration.LegacyUpgradeFixtureTest';
const AVD='cutit-migration-fixture';
if(process.env.GITHUB_ACTIONS!=='true'||process.env.CUTIT_SYNTHETIC_MIGRATION_FIXTURE!=='1')throw Error('Disposable CI fixture only');
const serial=process.env.ANDROID_SERIAL;
if(!/^emulator-\d+$/.test(serial??''))throw Error('Refuse non-emulator device');
const [oldApk,newApk,testApk,...extra]=process.argv.slice(2).map(p=>resolve(p));
if(!oldApk||!newApk||!testApk||extra.length||![oldApk,newApk,testApk].every(p=>existsSync(p)))throw Error('Usage: run-upgrade.mjs old-signed.apk rn-fixture-signed.apk test-signed.apk');
const sdk=process.env.ANDROID_HOME;if(!sdk)throw Error('ANDROID_HOME missing');
const buildTools=readdirSync(join(sdk,'build-tools')).filter(v=>/^\d+\.\d+\.\d+$/.test(v)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).at(-1);
if(!buildTools)throw Error('SDK build-tools missing');
const tools=join(sdk,'build-tools',buildTools), aapt=join(tools,'aapt'), apksigner=join(tools,'apksigner');
const cmd=(file,args,timeout=60_000)=>execFileSync(file,args,{encoding:'utf8',timeout,maxBuffer:4_000_000,stdio:['ignore','pipe','pipe']});
const adb=(...args)=>cmd('adb',['-s',serial,...args]);
function verifiedFixtureSigner(sign){
  const lines=sign.split(/\r?\n/);
  const signers=lines.filter(line=>/^Number of signers:/i.test(line));
  // Count every certificate SHA-256 line, including unknown schemes, before accepting
  // the single recognized signer format used by Build Tools 36 and 37.
  const certificates=lines.filter(line=>/certificate SHA-256 digest:/i.test(line));
  const digest=/^(?:Signer #1|V2 Signer:|V3\.0 Signer:) certificate SHA-256 digest: ([a-fA-F0-9]{64})$/.exec(certificates[0]??'');
  if(lines.filter(line=>line==='Verifies').length!==1||lines.some(line=>/DOES NOT VERIFY/i.test(line))||
     signers.length!==1||signers[0]!=='Number of signers: 1'||certificates.length!==1||!digest)
    throw Error('Invalid fixture APK metadata/signature');
  return digest[1].toLowerCase();
}
function apkMeta(path){
  const badging=cmd(aapt,['dump','badging',path]);
  // APK instrumentation do Android Gradle dựng không khai versionCode (aapt in chuỗi rỗng).
  // Vẫn đọc được package để kiểm; app cũ/mới bắt buộc có versionCode ở guard bên dưới.
  const pkg=/^package: name='([^']+)' versionCode='(\d*)'/m.exec(badging);
  // execFileSync also refuses nonzero signature verification before parsing its output.
  const sign=cmd(apksigner,['verify','--verbose','--print-certs',path]);
  if(!pkg)throw Error('Invalid fixture APK metadata/signature');
  return {id:pkg[1],version:pkg[2]===''?null:Number(pkg[2]),cert:verifiedFixtureSigner(sign)};
}
const old=apkMeta(oldApk),next=apkMeta(newApk),test=apkMeta(testApk);
const expectedFixtureCert=(process.env.CUTIT_FIXTURE_CERT_SHA256??'').trim().toLowerCase();
const publicProductionCert=(process.env.CUTIT_PRODUCTION_CERT_SHA256??'').trim().toLowerCase();
if(!/^[a-f0-9]{64}$/.test(expectedFixtureCert)||!/^[a-f0-9]{64}$/.test(publicProductionCert)||expectedFixtureCert===publicProductionCert)throw Error('Expected isolated ephemeral fixture certificate required');
if(old.id!==FIXTURE||next.id!==FIXTURE||test.id!==TEST||!Number.isSafeInteger(old.version)||!Number.isSafeInteger(next.version)||old.version>=next.version||old.cert!==expectedFixtureCert||next.cert!==expectedFixtureCert||test.cert!==expectedFixtureCert)throw Error('Fixture package/certificate/version guard failed');
function verifyAvd(){if(adb('emu','avd','name').split(/\r?\n/)[0].trim()!==AVD)throw Error('Wrong disposable AVD');}
verifyAvd();
// No external traffic. Both fixture APKs are built with synthetic-only URLs/assets, and this AVD
// is dedicated to this test. Network remains disabled throughout migration assertions.
adb('shell','cmd','connectivity','airplane-mode','enable');adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');
if(adb('shell','settings','get','global','airplane_mode_on').trim()!=='1')throw Error('Fixture isolation failed');
const dumpPath='/sdcard/cutit-migration-fixture-ui.xml';
async function dump(){
  // uiautomator can return success with no new hierarchy. Never reuse a previous scenario's dump.
  adb('shell','rm','-f',dumpPath);
  const status=adb('shell','uiautomator','dump',dumpPath);
  if(!/dumped to:/i.test(status))throw Error('Fresh fixture hierarchy unavailable');
  const xml=adb('shell','cat',dumpPath);
  if(!xml.includes('<hierarchy')||!xml.trimEnd().endsWith('</hierarchy>'))throw Error('Incomplete fixture hierarchy');
  return xml;
}
async function waitXml(predicate,timeout=60_000){const end=Date.now()+timeout;while(Date.now()<end){try{const xml=await dump();if(xml.includes('FIXTURE SEED FAILED'))throw Error('Actual legacy seed failed');if(predicate(xml))return xml;}catch(err){if(err.message==='Actual legacy seed failed')throw err;}await sleep(500);}throw Error('Timed out waiting for fixture UI');}
function tapText(xml,text){
  const node=(xml.match(/<node\b[^>]*>/g)??[]).find(n=>n.includes(`text="${text}"`)||n.includes(`content-desc="${text}"`));
  const bounds=node&&/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
  if(!bounds)throw Error('Fixture seed button not found');
  const [x1,y1,x2,y2]=bounds.slice(1).map(Number);adb('shell','input','tap',String(Math.floor((x1+x2)/2)),String(Math.floor((y1+y2)/2)));
}
function hasPackage(id){return adb('shell','pm','list','packages',id).split(/\r?\n/).includes(`package:${id}`);}
function clean(){verifyAvd();for(const id of [TEST,FIXTURE])if(hasPackage(id))adb('uninstall',id);}
function instrument(scenario,phase){
  adb('logcat','-b','crash','-c');adb('logcat','-c');
  const args=['-s',serial,'shell','am','instrument','-w','-r','-e','class',CLASS,'-e','scenario',scenario,'-e','phase',phase,RUNNER];
  let output='';try{output=cmd('adb',args,180_000)}catch(err){output=String(err.stdout??'');}
  const ok=/OK \(1 test\)/.test(output)&&!/(FAILURES!!!|INSTRUMENTATION_FAILED)/.test(output);
  if(phase==='interrupt'){
    // The native journal listener must kill the fixture process. On retry the test *also* asserts
    // persisted IN_PROGRESS before starting RN, so an unrelated early crash is never success.
    if(ok)throw Error('Expected process interruption did not occur');
  }else if(!ok){
    // Only synthetic test diagnostics; never emit the seeded auth secret, even on failed assertions.
    const redact=text=>text.replaceAll('synthetic-offline-test-refresh-000000','[redacted fixture credential]');
    console.error(redact(output).split(/\r?\n/).slice(-30).join('\n'));
    // Tiến trình chết trước khi JUnit báo kết quả thì am chỉ in "Process crashed": đọc stack của riêng gói thử.
    let crash='';try{crash=adb('logcat','-b','crash','-d','-v','brief')}catch{}
    console.error(redact(crash).split(/\r?\n/).filter(line=>/AndroidRuntime|DEBUG/.test(line)).slice(0,60).map(line=>line.slice(0,400)).join('\n')||'No crash buffer');
    // App đứng ở màn nào và JS báo mã gì: chỉ thẻ của React Native và mã lý do cố định, không in dữ liệu.
    let app='';try{app=adb('logcat','-d','-v','brief','ReactNativeJS:V','ReactNative:W','ReactHost:W','SoLoader:W','AndroidRuntime:E','CuTitLegacy:W','chromium:W','*:S')}catch{}
    console.error(redact(app).split(/\r?\n/).slice(-60).map(line=>line.slice(0,400)).join('\n')||'No app log');
    throw Error(`Fixture instrumentation assertions failed (${scenario}/${phase})`);
  }
}
const scenarios=[['match','SEED MATCH'],['auth-only','SEED AUTH ONLY'],['mismatch','SEED MISMATCH'],['pending','SEED PENDING'],['supported-pending','SEED SUPPORTED PENDING'],['other-owner','SEED OTHER OWNER'],['orphan-chat','SEED ORPHAN CHAT'],['retained-cache','SEED RETAINED CACHE'],['interrupted','SEED MATCH'],['ownerless-device','SEED OWNERLESS DEVICE'],['ownerless-private','SEED OWNERLESS PRIVATE'],['ownerless-draft','SEED OWNERLESS DRAFT'],['rich-owner','SEED RICH OWNER']];
try{
  for(const [scenario,button] of scenarios){
    clean();verifyAvd();adb('install',oldApk);
    adb('shell','am','start','-n',`${FIXTURE}/vn.edu.uit.becutit.MainActivity`);
    const xml=await waitXml(s=>s.includes(button));tapText(xml,button);
    await waitXml(s=>s.includes(`READY ${scenario==='interrupted'?'match':scenario}`));
    adb('shell','am','force-stop',FIXTURE);
    // The sole upgrade step: existing fixture package, higher version, same certificate, no wipe.
    adb('install','-r',newApk);adb('install','-r',testApk);
    if(scenario==='interrupted'){instrument('match','interrupt');instrument('match','retry');}
    else instrument(scenario,'normal');
    console.log(`Actual legacy upgrade fixture passed: ${scenario}`);
  }
}finally{clean();}
console.log('Actual same-ID synthetic upgrade scenarios passed');
