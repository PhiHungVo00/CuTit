import React,{useEffect,useRef,useState,type ComponentType} from 'react';
import {ActivityIndicator,Pressable,StyleSheet,Text,View} from 'react-native';
import {ensureLegacyUpgrade,acknowledgeRetainedNotice,type BootstrapResult} from './legacyBootstrap';

function message(reason:string):string {
  switch(reason) {
    case 'legacy-chat-recovery-required': return 'Lịch sử hội thoại cũ chưa xác minh được chủ. Dữ liệu vẫn còn trên máy; chưa thể chuyển an toàn.';
    case 'legacy-social-pending':
    case 'legacy-social-recovery-required':
    case 'legacy-social-media-unavailable':
    case 'legacy-social-unowned': return 'Còn tin nhắn hoặc tệp chưa gửi. Dữ liệu vẫn còn trên máy; cần xử lý bản cũ trước khi chuyển.';
    case 'legacy-draft-recovery-required':
    case 'legacy-verified-draft-recovery-required':
    case 'legacy-draft-retained-count-changed': return 'Có bài học đang làm dở chưa thể chuyển an toàn. Dữ liệu gốc vẫn còn trên máy.';
    case 'legacy-version-unsupported': return 'Bản lưu này có phiên bản cũ chưa được xác minh để chuyển. Dữ liệu gốc vẫn còn trên máy; cần hỗ trợ chuyển đổi an toàn.';
    case 'legacy-feedback-recovery-required': return 'Có bản nháp góp ý chưa gửi. Dữ liệu gốc vẫn còn trên máy.';
    case 'legacy-owner-unconfirmed':
    case 'legacy-owner-unknown':
    case 'legacy-owner-changed':
    case 'legacy-target-exists':
    case 'legacy-journal-owner-mismatch': return 'Chưa thể xác nhận dữ liệu thuộc đúng tài khoản. Không có dữ liệu cũ nào bị ghi đè.';
    default:return 'Chưa chuyển dữ liệu được một cách an toàn. Hãy thử lại; dữ liệu gốc vẫn được giữ.';
  }
}
export function LegacyUpgradeGate({loadApp,bootstrap=ensureLegacyUpgrade,acknowledge=acknowledgeRetainedNotice}:{
  loadApp:()=>ComponentType;
  bootstrap?:()=>Promise<BootstrapResult>;
  acknowledge?:()=>Promise<void>;
}){
  const [attempt,setAttempt]=useState(0);
  const [state,setState]=useState<BootstrapResult>();
  const [App,setApp]=useState<ComponentType>();
  const dismissing=useRef(false);
  useEffect(()=>{
    let mounted=true;
    setState(undefined);
    void bootstrap().then(result=>{
      if(!mounted)return;
      // Mã lý do cố định, không kèm dữ liệu; cần để hỗ trợ khi bản nâng cấp bị giữ lại.
      if(result.status==='blocked')console.warn('CUTIT_LEGACY_UPGRADE blocked '+result.reason);
      if(result.status==='ready'&&!result.retained){
        // require App chỉ chạy ở nhánh đã có commit. Không nạp store hoặc đăng nhập trong gate.
        try{const Loaded=loadApp();setApp(()=>Loaded);}catch{setState({status:'blocked',reason:'legacy-app-start-unavailable'});}
      }else setState(result);
    }).catch(()=>{if(mounted)setState({status:'blocked',reason:'legacy-storage-unavailable'});});
    return()=>{mounted=false;};
  },[attempt,bootstrap,loadApp]);
  if(App)return <App/>;
  if(state?.status==='ready'&&state.retained){
    const kept=state.retained;
    return <View style={styles.screen}>
      <View testID="legacy-migration-retained" accessibilityLabel="legacy-migration-retained" style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>Dữ liệu cũ vẫn được giữ</Text>
        {kept.chat?<Text style={styles.copy}>Lịch sử hội thoại cũ chưa xác minh được chủ nên được giữ nguyên trên máy, không nhập vào tài khoản này.</Text>:null}
        {kept.feedback?<Text style={styles.copy}>Bản nháp góp ý cũ chưa xác minh được chủ vẫn được giữ nguyên, không hiển thị hoặc tự gửi.</Text>:null}
        {kept.draftCount?<Text style={styles.copy}>Có {kept.draftCount} bản nháp bài học hoặc bài kiểm tra cũ chưa xác minh được chủ, được giữ nguyên trên máy, không nhập vào tài khoản này.</Text>:null}
        {kept.socialCount?<Text style={styles.copy}>Có {kept.socialCount} bản ghi hàng đợi chưa xác minh được chủ đang được giữ nguyên, không nhập hoặc tự gửi.</Text>:null}
        <Text style={styles.copy}>Dữ liệu đã có trên máy chủ sẽ được đồng bộ theo đúng tài khoản. Không xóa dữ liệu ứng dụng nếu còn cần phục hồi phần cũ.</Text>
        <Pressable testID="legacy-migration-retained-dismiss" accessibilityLabel="legacy-migration-retained-dismiss" accessibilityRole="button" style={styles.button} onPress={()=>{
          // Migration đã hoàn tất. Nếu không lưu được dấu đã đọc, báo lại ở lần mở sau.
          if(dismissing.current)return;
          dismissing.current=true;
          void acknowledge().catch(()=>undefined).then(()=>{
            try{const Loaded=loadApp();setApp(()=>Loaded);}catch{setState({status:'blocked',reason:'legacy-app-start-unavailable'});}
          });
        }}><Text style={styles.buttonText}>Mở ứng dụng</Text></Pressable>
      </View>
    </View>;
  }
  return <View style={styles.screen}>
    {state?.status==='blocked'?
      <View testID="legacy-migration-blocked" accessibilityLabel="legacy-migration-blocked" style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>Tạm dừng nâng cấp</Text>
        <Text style={styles.copy}>{message(state.reason)}</Text>
        <Text style={styles.copy}>Không gỡ ứng dụng hoặc xóa dữ liệu ứng dụng khi chưa hoàn tất.</Text>
        <Pressable testID="legacy-migration-retry" accessibilityRole="button" style={styles.button} onPress={()=>setAttempt(n=>n+1)}>
          <Text style={styles.buttonText}>Thử lại</Text>
        </Pressable>
      </View>:
      <View testID="legacy-migration-loading" accessibilityLabel="legacy-migration-loading" style={styles.card}>
        <ActivityIndicator color="#A25338"/>
        <Text accessibilityRole="header" style={styles.title}>Đang kiểm tra dữ liệu…</Text>
        <Text style={styles.copy}>Giữ nguyên tiến độ và tài khoản trước khi mở ứng dụng.</Text>
      </View>}
  </View>;
}
const styles=StyleSheet.create({
 screen:{flex:1,backgroundColor:'#FBF3E4',alignItems:'center',justifyContent:'center',padding:24},
 card:{maxWidth:420,width:'100%',gap:12,padding:18},
 title:{fontSize:22,fontWeight:'700',color:'#37271D'},copy:{fontSize:16,lineHeight:23,color:'#49392D'},
 button:{backgroundColor:'#A25338',padding:14,borderRadius:16,alignItems:'center'},buttonText:{color:'#FFF9F0',fontSize:16,fontWeight:'700'},
});
