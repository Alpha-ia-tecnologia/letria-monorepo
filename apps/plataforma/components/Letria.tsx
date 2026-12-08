'use client';
import { LUMI_PREVIEW } from '@/lib/speech-content';
import {getActivityTheme} from '@/lib/activity-theme';
import {useCallback,useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {ArrowDownToLine,ArrowRight,ArrowUpRight,AudioLines,Award,Bell,BookOpen,Bot,Check,CheckCircle2,ChevronDown,ChevronRight,CloudOff,Compass,Crown,Flame,Flag,Gamepad2,GraduationCap,HelpCircle,Heart,Home,LoaderCircle,Lock,Map,Menu,MessageCircle,Mountain,Rocket,Search,Settings2,ShieldCheck,Sparkles,Star,Sun,TreePine,Trophy,Users,Volume2,X,Zap} from 'lucide-react';
import {worlds,diagnosticQuestions,type Activity} from '@/lib/content';
import {activityCatalog, getCatalogActivity, filterActivityCatalog} from '@/lib/activity-catalog';
import {getWorldStatus,getRecommendation,getSummary} from '@/lib/pedagogy';
import type {PlatformData,PlatformAction,ApiResult,Role} from '@/lib/types';
import {ApiClientError,queuedSubmissionAction,api,cachePlatform,cachedPlatform,clearOffline,enqueue,isConnectionError,queued,dequeue,progressFromSubmissions,sendQueued} from '@/lib/client';
import {useSectionHistory} from '@/lib/section-history';
import Educator from './Educator';
import Game, {type GameNavigation} from './Game';
import StudentStart from './StudentStart';
import UsageGuide from './UsageGuide';
import {getStudentTasks,getStudentNextStep,taskDueLabel} from '@/lib/student-journey';
import './user-journey.css';
import Modal from './Modal';
import ChangePassword from './ChangePassword';
import JourneyMap from './JourneyMap';
import LumiTutor from './LumiTutor';
import ComputationalLab from './ComputationalLab';
import SpeechButton from './SpeechButton';
import {stopSpeech} from '@/lib/speech';
import {useLocalPreference} from '@/lib/preferences';
import type {Submission} from '@/lib/types';
const roleLabels:Record<Role,string>={student:'Estudante',teacher:'Professor',guardian:'Responsável',admin:'Administrador'};
const worldNames=['Floresta das Letras','Vale dos Sons','Ilha das Palavras','Montanha das Frases','Castelo das Histórias'];
const worldIcons=[TreePine,AudioLines,BookOpen,Mountain,Crown];
const avatarOptions=['🦊','🐼','🐸','🐱','🦁','🐻','🐰','🦉'];
const studentNav=[{id:'dashboard',label:'Início',icon:Home},{id:'missions',label:'Atividades da turma',icon:Flag},{id:'worlds',label:'Trilha de ilhas',icon:Map},{id:'computational',label:'Lógica e programação',icon:Bot},{id:'achievements',label:'Minhas conquistas',icon:Trophy}];
const studentExtraNav={id:'library',label:'Todas as atividades',icon:BookOpen};
const teacherNav=[{id:'dashboard',label:'Início',icon:Home},{id:'classes',label:'Turmas e alunos',icon:Users},{id:'activities',label:'Escolher atividades',icon:BookOpen},{id:'reports',label:'Acompanhar alunos',icon:Award},{id:'messages',label:'Avisos e orientações',icon:MessageCircle}];
interface InstallPrompt extends Event{prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>}
async function pendingFor(data:PlatformData|null){if(!data)return 0;const owner=`${data.session.institutionId}:${data.session.studentId}`;return (await queued()).filter(item=>item.owner===owner).length;}
function today(date:string){return new Date(date).toLocaleDateString('pt-BR')===new Date().toLocaleDateString('pt-BR');}
function ActivityCard({activity:a,submissions,onPlay}:{activity:Activity;submissions:Submission[];onPlay:(activity:Activity)=>void}){const completed=submissions.some(s=>s.activityId===a.id);const Icon=worldIcons[a.worldId-1]||BookOpen;return <button className="activity-card" onClick={()=>onPlay(a)}><div className={`activity-art activity-art-${a.worldId}`}><Icon size={32} strokeWidth={1.5}/><span className="activity-art-letter">{a.worldId===1?'Aa':a.worldId===2?'♪':a.worldId===3?'BA':a.worldId===4?'Era…':'ABC'}</span>{completed&&<span className="completed-dot"><Check size={13}/></span>}</div><div className="activity-card-copy"><span className="eyebrow">{worldNames[a.worldId-1]}</span><h3>{a.title}</h3><p>{a.description}</p><div><span><Gamepad2 size={14}/> {a.questions.length} desafios</span><span><Star size={13}/> {a.xp} XP</span></div></div><ChevronRight className="activity-chevron" size={20}/></button>;}
export default function Letria({allowDemo=false,demoRole}:{allowDemo?:boolean;demoRole?:Role}){
 const [data,setData]=useState<PlatformData|null>(null),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState(''),[section,setSection]=useState('dashboard'),[modal,setModal]=useState(''),[activeGame,setActiveGame]=useState<Activity|null>(null),[online,setOnline]=useState(true),[syncing,setSyncing]=useState(false),[pending,setPending]=useState(0),[mobileOpen,setMobileOpen]=useState(false),[toast,setToast]=useState(''),[query,setQuery]=useState(''),[worldFilter,setWorldFilter]=useState(0),[installPrompt,setInstallPrompt]=useState<InstallPrompt|null>(null),[downloading,setDownloading]=useState(false),[updateReady,setUpdateReady]=useState(false);
 const [lumiOpen,setLumiOpen]=useState(false);
 const gameNavigation=useRef<GameNavigation>(null);
 const educatorWindow=useRef<(()=>void)|null>(null);
 const requestedDestination=useRef<string|null>(null);
 const cancelExit=useCallback(()=>{requestedDestination.current=null;},[]);
 const [lumiPace]=useLocalPreference('letria-lumi-voice-pace','natural');
 const lumiVoice=useMemo(()=>({profile:'conversation' as const,pace:lumiPace==='calm'?'calm' as const:'natural' as const,requireNatural:true}),[lumiPace]);
 const closeLumi=useCallback(()=>setLumiOpen(false),[]);
 useEffect(()=>()=>stopSpeech(),[section,activeGame,data?.session.userId]);
 const dataRef=useRef(data);const syncLock=useRef(false);const refreshRequest=useRef<Promise<ApiResult>|null>(null);const demoStarted=useRef(false);
 useEffect(()=>{dataRef.current=data;void pendingFor(data).then(setPending).catch(()=>{});},[data]);
 const [contrastValue,saveContrast]=useLocalPreference('letria-contrast:'+(data?.session.userId||''),'false');const contrast=contrastValue==='true';const setContrast=(value:boolean)=>saveContrast(String(value));
 const [offlineValue,saveOffline]=useLocalPreference('letria-offline-ready','false');const offlineReady=offlineValue==='true';const setOfflineReady=(value:boolean)=>saveOffline(String(value));
 const tell=useCallback((message:string)=>setToast(message),[]);
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(''),5500);return()=>clearTimeout(t);},[toast]);
 const refresh=useCallback(async(timeoutMs?:number)=>{
  if(refreshRequest.current)return refreshRequest.current;
  const demo=allowDemo&&!demoStarted.current;
  if(demo)demoStarted.current=true;
  refreshRequest.current=(async()=>{
   const r=await api(undefined,{demo,role:demoRole,timeoutMs});
   setOnline(true);
   if(r.data){
    if(r.data.session.role==='guardian'&&dataRef.current?.session.userId!==r.data.session.userId)setSection('family');
    setData(r.data);
    await cachePlatform(r.data).catch(()=>{});
    if(demo&&new URLSearchParams(window.location.search).get('demo')==='1')window.history.replaceState(null,'','/plataforma');
   }
   return r;
  })().catch(e=>{if(isConnectionError(e))setOnline(false);throw e;}).finally(()=>{refreshRequest.current=null;});
  return refreshRequest.current;
 },[allowDemo,demoRole]);
 const sync=useCallback(async()=>{
  if(syncLock.current||!navigator.onLine||!dataRef.current)return;
  syncLock.current=true;
  try{
   const owner=`${dataRef.current.session.institutionId}:${dataRef.current.session.studentId}`;
   const items=(await queued()).filter(item=>item.owner===owner);
   if(!items.length)return;
   setSyncing(true);
   const {sent,refused,stopped}=await sendQueued(items,{
    send:async item=>{
     // The account may have changed while answers were being sent.
     if(item.owner!==`${dataRef.current?.session.institutionId}:${dataRef.current?.session.studentId}`)throw new Error('OTHER_ACCOUNT');
     await api(queuedSubmissionAction(item));
    },
    remove:dequeue,
   });
   setPending(await pendingFor(dataRef.current));
   if(sent||refused)await refresh();
   if(refused)tell(refused===1?'Uma atividade salva não pôde ser enviada porque a escola a mudou ou retirou.':`${refused} atividades salvas não puderam ser enviadas porque a escola as mudou ou retirou.`);
   else if(sent&&!stopped)tell('Pronto! Suas descobertas foram sincronizadas.');
  }catch{}finally{setSyncing(false);syncLock.current=false;}
 },[refresh,tell]);
 const reconnect=useCallback(async()=>{
  try{await refresh();await sync();}
  catch(e){if(e instanceof ApiClientError&&e.code==='UNAUTHENTICATED'&&!gameNavigation.current){await clearOffline({preserveQueue:true}).catch(()=>{});window.location.replace('/login');}}
 },[refresh,sync]);
 useEffect(()=>{
  void (async()=>{
   const cached=await cachedPlatform().catch(()=>undefined);
   // With a copy on this device there is no reason to wait long for a slow connection.
   try{setOnline(navigator.onLine);await refresh(cached?8000:undefined);}
   catch(e){
    if(e instanceof ApiClientError&&e.code==='UNAUTHENTICATED'){await clearOffline({preserveQueue:true}).catch(()=>{});window.location.replace('/login');return;}
    if(cached&&isConnectionError(e)){setData(cached);if(cached.session.role==='guardian')setSection('family');}
    else setLoadError(e instanceof Error?e.message:'Não foi possível carregar a aventura.');
   }finally{setLoading(false);setPending(await pendingFor(dataRef.current).catch(()=>0));}
  })();
  if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js').then(reg=>{if(reg.waiting)setUpdateReady(true);reg.addEventListener('updatefound',()=>{const worker=reg.installing;worker?.addEventListener('statechange',()=>{if(worker.state==='installed'&&navigator.serviceWorker.controller)setUpdateReady(true);});});}).catch(()=>{});}
  const goOnline=()=>void reconnect();
  const goOffline=()=>setOnline(false);
  const install=(e:Event)=>{e.preventDefault();setInstallPrompt(e as InstallPrompt);};
  window.addEventListener('online',goOnline);window.addEventListener('offline',goOffline);window.addEventListener('beforeinstallprompt',install);
  return()=>{window.removeEventListener('online',goOnline);window.removeEventListener('offline',goOffline);window.removeEventListener('beforeinstallprompt',install);};
 },[refresh,reconnect]);
 // Wi-Fi that stays connected without internet raises no browser event, so try again from time to time.
 const disconnected=!loading&&Boolean(data)&&!online;
 useEffect(()=>{if(!disconnected)return;const retry=setInterval(()=>void reconnect(),30000);return()=>clearInterval(retry);},[disconnected,reconnect]);
 useEffect(()=>{if(!loading)void queued().then(()=>sync()).catch(()=>{});},[loading,sync]);
 useEffect(()=>{document.documentElement.classList.toggle('high-contrast',contrast);},[contrast]);
 const settings=data?.settings;
 useEffect(()=>{if(settings){document.documentElement.style.fontSize=`${16*settings.fontScale}px`;document.documentElement.classList.toggle('reduce-motion',settings.reducedMotion);}},[settings]);
 const act=useCallback(async(action:PlatformAction):Promise<ApiResult>=>{
  const current=dataRef.current;
  const identityAction=['switchRole','login','studentLogin','register','logout'].includes(action.action);
  const learning=action.action==='submit'||action.action==='diagnostic';
  const offlineSave=async()=>{
   if(!current||current.session.role!=='student'||!current.session.studentId||!('submissionId'in action))throw new Error('Conecte-se à internet para esta ação.');
   await enqueue({id:action.submissionId,owner:`${current.session.institutionId}:${current.session.studentId}`,action:{...action,studentId:current.session.studentId},createdAt:new Date().toISOString()});
   setPending(await pendingFor(dataRef.current));
   return {ok:true,code:'OFFLINE_QUEUED'};
  };
  if(!navigator.onLine){
   if(learning)return offlineSave();
   throw new Error('Esta ação precisa de conexão. As atividades baixadas continuam disponíveis.');
  }
  try{
   const scopedAction=learning&&current?.session.role==='student'&&current.session.studentId?{...action,studentId:current.session.studentId}:action;
   // A saved answer can be sent again safely, so the child does not wait long for a slow connection.
   const result=await api(scopedAction,learning?{timeoutMs:10000}:undefined);
   setOnline(true);
   if(identityAction){await clearOffline({preserveQueue:true}).catch(()=>{});setActiveGame(null);setLumiOpen(false);}
   if(action.action==='logout'){setData(null);window.location.assign('/login');}
   if(result.data){setData(result.data);await cachePlatform(result.data).catch(()=>{});}
   return result;
  }catch(e){
   if(isConnectionError(e))setOnline(false);
   if(learning&&(isConnectionError(e)||!navigator.onLine))return offlineSave();
   throw e;
  }
 },[]);
 const student=data?.students.find(s=>s.id===data.session.studentId)||data?.students[0];
 const submissions=useMemo(()=>data?.submissions.filter(s=>s.studentId===student?.id)||[],[data,student?.id]);
 const progress=useMemo(()=>progressFromSubmissions(submissions),[submissions]);
 const summary=getSummary(progress),recommendation=getRecommendation(progress);
 const [avatar,setAvatar]=useLocalPreference('letria-avatar:'+(data?.session.userId||''),student?.avatar||'🦊');
 const isStudent=data?.session.role==='student';const isGuardian=data?.session.role==='guardian';
 const nav=isStudent?[...studentNav,studentExtraNav]:isGuardian?[{id:'family',label:'Acompanhar criança',icon:Heart},{id:'messages',label:'Avisos e orientações',icon:MessageCircle}]:[...teacherNav,...(data?.session.role==='admin'?[{id:'admin',label:'Contas da escola',icon:ShieldCheck}]:[])];
 useSectionHistory({ready:!loading&&Boolean(data),section,sections:nav.map(item=>item.id),inActivity:Boolean(activeGame),onSection:setSection,closeWindow:()=>{
  if(activeGame)gameNavigation.current?.requestExit();
  else if(educatorWindow.current)educatorWindow.current();
  else if(modal||mobileOpen||lumiOpen){setModal('');setMobileOpen(false);setLumiOpen(false);}
  else return false;
  return true;
 }});
 const unread=data?.notifications.filter(n=>!n.read).length||0;
 const doneToday=submissions.filter(s=>today(s.completedAt)).length;
 const dailyMissions=[{title:'Uma nova descoberta',description:'Conclua uma atividade hoje',current:Math.min(doneToday,1),total:1,icon:Compass},{title:'Vamos praticar?',description:'Conclua 3 atividades hoje',current:Math.min(doneToday,3),total:3,icon:Zap},{title:'Sempre aprendendo',description:'Explore 2 mundos diferentes',current:Math.min(new Set(submissions.map(s=>getCatalogActivity(s.activityId)?.worldId).filter(Boolean)).size,2),total:2,icon:Map}];
 function navigate(id:string){setMobileOpen(false);if(activeGame){requestedDestination.current=id;if(!gameNavigation.current?.requestExit())requestedDestination.current=null;return;}setSection(id);setQuery('');if(id==='worlds')setWorldFilter(0);window.scrollTo({top:0,behavior:data?.settings.reducedMotion?'auto':'smooth'});}
 function play(a:Activity){requestedDestination.current=null;setActiveGame(a);setMobileOpen(false);window.scrollTo(0,0);}
 function diagnostic(){play({id:'diagnostic',worldId:1,title:'Minha primeira descoberta',description:'Vamos conhecer o que você já sabe, sem pressa.',type:'choice',durationMinutes:8,xp:0,skill:'Diagnóstico inicial',questions:diagnosticQuestions});setModal('');}
 async function switchRole(role:Role){try{await act({action:'switchRole',role});setSection(role==='guardian'?'family':'dashboard');setModal('');}catch(e){tell((e as Error).message);}}
 async function downloadOffline(){setDownloading(true);try{if(!('serviceWorker'in navigator))throw new Error('Este navegador não permite baixar atividades.');let readyTimeout:ReturnType<typeof setTimeout>|undefined;const reg=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>{readyTimeout=setTimeout(()=>reject(new Error('Não foi possível preparar o modo offline. Atualize a página e tente novamente.')),10000);})]).finally(()=>clearTimeout(readyTimeout));const worker=reg.active;if(!worker)throw new Error('Atualize a página uma vez para preparar o aplicativo.');if(!dataRef.current)throw new Error('Abra sua aventura antes de baixar.');await cachePlatform(dataRef.current);const urls=['/plataforma','/','/art/ecosystem-sounds.webp','/art/ecosystem-words.webp','/art/ecosystem-phrases.webp','/art/ecosystem-stories.webp','/art/ecosystem-logic.webp','/art/trail-island.webp','/art/lumi-explorer.webp','/art/hero-adventure.webp','/icon-192.png','/icon-512.png','/manifest.webmanifest',...performance.getEntriesByType('resource').map(r=>r.name).filter(u=>new URL(u,location.origin).origin===location.origin),...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]')).map(s=>s.src),...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"],link[rel="modulepreload"]')).map(s=>s.href)];await new Promise<void>((resolve,reject)=>{const channel=new MessageChannel();const timeout=setTimeout(()=>reject(new Error('O download demorou demais. Tente novamente com uma conexão estável.')),250000);channel.port1.onmessage=e=>{clearTimeout(timeout);channel.port1.close();if(e.data.ok)resolve();else reject(new Error(e.data.error||'Não foi possível baixar todos os arquivos. Tente novamente.'));};const publicUrls=urls.filter(value=>{const u=new URL(value,location.origin);return u.origin===location.origin&&!u.search&&(u.pathname==='/'||u.pathname==='/plataforma'||/^\/(assets|_next\/static|fonts)\//.test(u.pathname)||['/art/ecosystem-sounds.webp','/art/ecosystem-words.webp','/art/ecosystem-phrases.webp','/art/ecosystem-stories.webp','/art/ecosystem-logic.webp','/art/trail-island.webp','/art/lumi-explorer.webp','/art/hero-adventure.webp','/icon-192.png','/icon-512.png','/manifest.webmanifest'].includes(u.pathname));});worker.postMessage({type:'DOWNLOAD',urls:publicUrls},[channel.port2]);});setOfflineReady(true);localStorage.setItem('letria-offline-ready','true');tell('Suas ilhas, '+activityCatalog.length+' atividades e explorações de lógica estão prontas para usar sem internet!');}catch(e){tell((e as Error).message);}finally{setDownloading(false);}}
 async function install(){if(installPrompt){await installPrompt.prompt();const choice=await installPrompt.userChoice;if(choice.outcome==='accepted')setInstallPrompt(null);}else setModal('install');}
 async function setting(values:Partial<PlatformData['settings']>){try{await act({action:'saveSettings',...values});}catch(e){tell((e as Error).message);}}
 const allActivities=[...activityCatalog,...(data?.customActivities.filter(a=>a.status==='published')||[])];
 const studentTasks=getStudentTasks(data?.assignments||[],submissions,student,allActivities);
 const pendingTasks=studentTasks.filter(task=>!task.submitted);
 const nextStep=getStudentNextStep(studentTasks,progress.diagnosticComplete,submissions.length>0,recommendation.activity,recommendation.reason);
 function startNext(){if(nextStep.activity)play(nextStep.activity);else diagnostic();}
 const filteredActivities=filterActivityCatalog(allActivities,{worldId:worldFilter,search:query});
 const openClose=useCallback(()=>setModal(''),[]);
 if(loading)return <div className="loading-screen"><div className="brand-mark"><BookOpen/></div><h1>Letria<span>✦</span></h1><p>Preparando a sua próxima descoberta…</p><LoaderCircle className="spin"/></div>;
 if(!data)return <div className="loading-screen"><BookOpen size={44}/><h1>Estamos quase lá</h1><p role="alert">{loadError||'Não foi possível conectar à plataforma.'}</p><button className="btn btn-primary" onClick={()=>window.location.reload()}>Tentar novamente</button></div>;
 return <div className={"app-shell "+(isStudent?"student-shell":"educator-shell")}><a href="#main-content" className="skip-link">Pular para o conteúdo</a>{mobileOpen&&<div className="sidebar-shade" onClick={()=>setMobileOpen(false)}/>}<aside className={`sidebar ${mobileOpen?'sidebar-open':''}`}><button className="brand" onClick={()=>navigate(isGuardian?'family':'dashboard')} aria-label="Letria, início"><span className="brand-mark"><BookOpen strokeWidth={2.3}/></span><span>letria<span className="brand-star">✦</span></span></button><div className="sidebar-label">{isStudent?'SEU CAMINHO PARA APRENDER':'SEU ESPAÇO NA ESCOLA'}</div><nav aria-label="Navegação principal">{nav.map(item=><button key={item.id} className={`nav-item ${item.id==='library'?'nav-secondary ':''}${section===item.id?'active':''}`} aria-current={section===item.id?"page":undefined} onClick={()=>navigate(item.id)}><item.icon size={20}/><span className="nav-label">{item.label}</span>{(item.id==='missions'||section===item.id)&&<span className="nav-indicators">{item.id==='missions'&&pendingTasks.length>0&&<span className="nav-count" aria-label={pendingTasks.length+' atividades para fazer'}>{pendingTasks.length}</span>}{section===item.id&&<span className="active-dot" aria-hidden="true"/>}</span>}</button>)}</nav><div className="sidebar-guidance"><Heart size={18}/><p>{isStudent?'Um passo de cada vez. Você pode pedir ajuda quando precisar.':isGuardian?'Veja as descobertas da criança e as orientações da escola.':'Comece pelo próximo passo indicado no Início.'}</p></div><div className="sidebar-bottom"><button className="nav-item" onClick={()=>setModal('guide')}><HelpCircle size={19}/><span className="nav-label">Como usar</span></button><button className="nav-item" onClick={()=>setModal('preferences')}><Settings2 size={19}/><span className="nav-label">Som e leitura</span></button><button className="nav-item" onClick={install}><ArrowDownToLine size={19}/><span className="nav-label">Instalar aplicativo</span></button><div className="sidebar-divider"/><button className="profile-switch" onClick={()=>setModal('profile')}><span className="avatar avatar-small">{isStudent?avatar:isGuardian?'💛':'👩‍🏫'}</span><span><strong>{data.session.name.split(' ')[0]}</strong><small>{roleLabels[data.session.role]}{data.session.isDemo?' · Demo':''}</small></span><ChevronDown size={15}/></button></div></aside><div className="app-body"><header className="topbar"><div className="topbar-location"><button className="icon-btn mobile-menu" aria-label="Abrir menu" onClick={()=>setMobileOpen(true)}><Menu/></button><button className="breadcrumb-logo" aria-label="Voltar ao início" onClick={()=>navigate(isGuardian?'family':'dashboard')}><Home size={17}/></button><span className="breadcrumb-slash">/</span><span>{activeGame?'Em uma aventura':nav.find(n=>n.id===section)?.label||'Início'}</span></div><div className="topbar-actions"><span className={`connection ${!online?'is-offline':''}`} title={online?'Conectado':'Sem conexão'}>{syncing?<LoaderCircle className="spin" size={13}/>:online?<span className="connection-dot"/>:<CloudOff size={14}/>}<span>{syncing?'Enviando respostas':online?'Conectado':'Sem internet'}{pending>0?` · ${pending} pendente(s)`:''}</span></span><button className="topbar-help" onClick={()=>setModal('guide')}><HelpCircle size={18}/><span>Como usar</span></button><button className="icon-btn notification-btn" aria-label={`Notificações${unread?`, ${unread} novas`:''}`} onClick={()=>{setModal('notifications');void act({action:'readNotifications'}).catch(e=>tell(e.message));}}><Bell size={20}/>{unread>0&&<span/>}</button><button className="avatar avatar-top" aria-label="Meu perfil" onClick={()=>setModal('profile')}>{isStudent?avatar:'👩‍🏫'}</button></div></header>{data.session.isDemo&&<div className="demo-banner"><span><Sparkles size={13}/> Você está explorando uma demonstração com dados fictícios.</span><button onClick={()=>window.location.assign('/login?modo=cadastro')}>Criar minha escola <ArrowUpRight size={13}/></button></div>}{!online&&<div className="offline-banner"><CloudOff size={16}/> {isStudent?'Você está sem internet. As respostas ficam salvas neste dispositivo até a conexão voltar.':'Sem conexão com a plataforma. Você está vendo os últimos dados salvos neste dispositivo.'}</div>}{updateReady&&<div className="offline-banner"><Sparkles size={16}/> Uma nova versão está pronta. Conclua sua atividade antes de atualizar.<button className="text-btn" disabled={!!activeGame||pending>0} onClick={async()=>{const reg=await navigator.serviceWorker.getRegistration();reg?.waiting?.postMessage({type:'SKIP_WAITING'});navigator.serviceWorker.addEventListener('controllerchange',()=>window.location.reload(),{once:true});}}>Atualizar</button></div>}<main id="main-content" tabIndex={-1} className={activeGame?'main-content game-main':section==='computational'?'main-content computational-main':'main-content'} style={activeGame?{'--world-sky':getActivityTheme(activeGame).sky,'--world-soft':getActivityTheme(activeGame).soft,'--world-accent':getActivityTheme(activeGame).accent} as CSSProperties:undefined}>{activeGame?<Game key={activeGame.id} navigationRef={gameNavigation} onExitCancel={cancelExit} returnLabel={section==='dashboard'?'Voltar ao início':'Voltar para '+(nav.find(item=>item.id===section)?.label||'atividades')} activity={activeGame} data={data} onAction={act} onClose={()=>{const destination=requestedDestination.current;requestedDestination.current=null;setActiveGame(null);if(destination)setSection(destination);setQuery('');void refresh().catch(()=>{});}} onRefresh={()=>void refresh().catch(()=>{})} onContinue={play}/>:!isStudent?<Educator data={data} onAction={act} section={section} onPlay={play} onNavigate={navigate} windowRef={educatorWindow}/>:section==='computational'?<ComputationalLab key={data.session.institutionId+':'+data.session.userId+':'+(data.session.studentId||'')} storageKey={'letria-computational-v1:'+data.session.institutionId+':'+data.session.userId+':'+(data.session.studentId||'')} sound={data.settings.sound} onClose={()=>navigate('dashboard')}/>:<>
 <div className="page-heading"><div><div className="eyebrow">{section==='dashboard'?'QUE BOM VER VOCÊ POR AQUI!':'CADA PASSO É UMA DESCOBERTA'}</div><h1>{section==='dashboard'?<>Oi, {data.session.name.split(' ')[0]}! <span className="wave" aria-hidden="true">👋</span></>:section==='worlds'?'Seu arquipélago de descobertas':section==='missions'?'Atividades da turma':section==='achievements'?'Sua coleção de descobertas.':'Todas as atividades'}</h1><p>{section==='dashboard'?'Pronto para aprender e se divertir?':section==='worlds'?'Cada ilha tem uma história. Cada descoberta faz seu mundo crescer.':section==='missions'?'Veja o que seu professor enviou. Comece pelas atividades para fazer.':section==='achievements'?'Cada conquista conta um pedacinho da sua história.':'Explore, pratique e reencontre suas atividades favoritas.'}</p></div></div>
 {section==='dashboard'&&<StudentStart next={nextStep} pending={pendingTasks.length} name={data.session.name.split(' ')[0]} completed={summary.completedActivities} xp={summary.xp} level={summary.level} levelProgress={summary.levelProgress} onStart={startNext} onNavigate={navigate} onHelp={()=>setLumiOpen(true)} onGuide={()=>setModal('guide')} onDownload={()=>void downloadOffline()} downloading={downloading} offlineReady={offlineReady} online={online} sound={data.settings.sound}/>}
 {section==='worlds'&&<JourneyMap key={worldFilter||'all'} initialWorld={worldFilter||undefined} progress={progress} onPlay={play} onHelp={()=>setLumiOpen(true)} onComputational={()=>navigate('computational')}/>}
 {section==='missions'&&<><section className="panel assignments-panel student-task-panel"><div className="section-title"><div><h2>{pendingTasks.length ? `${pendingTasks.length} ${pendingTasks.length===1?'atividade para fazer':'atividades para fazer'}` : 'Atividades enviadas pelo professor'}</h2><p>Seu resultado é enviado ao terminar. Sem internet, o envio acontece quando a conexão voltar. Você pode praticar novamente depois.</p></div><GraduationCap/></div>{studentTasks.length?studentTasks.map(({assignment,activity,submitted})=><div className={'assignment-line'+(submitted?' task-submitted':'')} key={assignment.id}><span className="mission-icon">{submitted?<CheckCircle2/>:<Flag/>}</span><div><span className="task-status">{submitted?'Já enviada':'Para fazer'}</span><strong>{assignment.title||activity?.title||'Atividade da turma'}</strong>{activity&&assignment.title&&assignment.title!==activity.title&&<p>{activity.title}</p>}<p>{taskDueLabel(assignment.dueDate)}</p>{!activity&&<p>A escola precisa disponibilizar esta atividade. Peça ajuda ao professor.</p>}</div><button className={'btn '+(submitted?'btn-secondary':'btn-primary')} disabled={!activity} onClick={()=>{if(activity)play(activity);}}>{submitted?'Praticar de novo':'Fazer atividade'} <ArrowRight size={15}/></button></div>):<div className="empty-state"><Flag size={30}/><h3>Seu professor ainda não enviou atividades</h3><p>Você já pode começar pela trilha. As atividades da turma aparecerão aqui quando forem enviadas.</p><button className="btn btn-primary" onClick={startNext}>Começar a aprender <ArrowRight size={16}/></button></div>}</section><details className="student-optional-practice"><summary>Quero praticar mais por conta própria</summary><p>Estas sugestões são opcionais. Faça no seu ritmo.</p><div className="mission-card-grid">{dailyMissions.map((m,i)=><section className="large-mission panel" key={m.title}><div className={`mission-icon mission-icon-${i}`}><m.icon size={26}/></div><h2>{m.title}</h2><p>{m.description}</p><div className="xp-track"><div style={{width:`${m.current/m.total*100}%`}}/></div><div className="mission-card-footer"><span>{m.current} de {m.total}</span></div><button className="btn btn-secondary" onClick={()=>play(recommendation.activity)}>Praticar <ArrowRight size={16}/></button></section>)}</div></details></>}
 {section==='achievements'&&<><div className="achievement-intro panel"><Trophy size={44}/><div><h2>Você está construindo uma história incrível.</h2><p>Suas conquistas celebram dedicação, curiosidade e aprendizado.</p></div><span className="badge">{summary.completedActivities} aventuras concluídas</span></div><div className="achievement-grid">{[{title:'Primeira descoberta',desc:'Conclua sua primeira aventura.',icon:Rocket,earned:summary.completedActivities>=1},{title:'Curiosidade sem fim',desc:'Explore 5 atividades diferentes.',icon:Compass,earned:summary.completedActivities>=5},{title:'Pequeno leitor',desc:'Consolide as letras e seus sons.',icon:BookOpen,earned:getWorldStatus(progress,1).mastered},{title:'De pouquinho em pouquinho',desc:'Pratique em 3 dias seguidos.',icon:Flame,earned:summary.streak>=3},{title:'Palavras ganham vida',desc:'Consolide sílabas e palavras.',icon:Sparkles,earned:getWorldStatus(progress,3).mastered},{title:'Um universo de histórias',desc:'Explore 20 atividades.',icon:Crown,earned:summary.completedActivities>=20}].map((a,i)=><section className={`achievement-card panel ${a.earned?'earned':''}`} key={a.title}><div className={`medal medal-${i%3}`}><a.icon size={38}/>{a.earned&&<span><Check size={12}/></span>}</div><h3>{a.title}</h3><p>{a.desc}</p><span className="achievement-state">{a.earned?<><CheckCircle2 size={13}/> Conquistada</>:<><Lock size={12}/> A caminho</>}</span></section>)}</div><section className="panel portfolio"><div className="section-title"><h2>Meu portfólio de descobertas</h2><BookOpen/></div>{submissions.length?submissions.slice(0,12).map(s=><div className="portfolio-row" key={s.id}><span className="mission-icon"><CheckCircle2 size={18}/></span><div><strong>{s.isDiagnostic?'Minha primeira descoberta':allActivities.find(a=>a.id===s.activityId)?.title||'Atividade da turma'}</strong><small>{new Date(s.completedAt).toLocaleDateString('pt-BR')} · {s.correct} descobertas em {s.total} desafios</small></div><span className="badge">+{s.xpEarned} XP</span></div>):<p className="muted">Suas atividades concluídas aparecerão aqui. Que tal começar a primeira?</p>}{data.recordings.filter(r=>r.studentId===student?.id).map(r=><div className="portfolio-row" key={r.id}><Volume2 size={20}/><div><strong>Minha leitura · {new Date(r.createdAt).toLocaleDateString('pt-BR')}</strong><audio controls preload="none" src={`/api/audio?id=${encodeURIComponent(r.id)}`}/></div></div>)}</section></>}
 {section==='library'&&<><div className="library-toolbar"><label className="search-field"><Search size={18}/><input placeholder="Buscar uma aventura, letra ou habilidade…" value={query} onChange={e=>setQuery(e.target.value)}/></label><select aria-label="Filtrar por mundo" value={worldFilter} onChange={e=>setWorldFilter(Number(e.target.value))}><option value={0}>Todos os mundos</option>{worlds.map((w,i)=><option value={w.id} key={w.id}>{worldNames[i]}</option>)}</select><button className="btn btn-secondary" onClick={downloadOffline} disabled={downloading}><ArrowDownToLine size={16}/> Baixar</button></div><p className="muted library-info">Aqui você pode escolher uma atividade para praticar livremente. Na trilha, cada atividade resolvida com 80% de acerto abre o próximo território.</p><div className="library-grid">{filteredActivities.map(a=><ActivityCard submissions={submissions} onPlay={play} key={a.id} activity={a}/>)}</div>{!filteredActivities.length&&<div className="empty-state"><Search size={32}/><h3>Nenhuma aventura encontrada</h3><p>Tente buscar com outra palavra.</p></div>}</>}
 <footer className="app-footer"><span><BookOpen size={14}/> letria <span>·</span> Uma aventura em cada palavra.</span><button onClick={()=>setModal('about')}>Feito para aprender <Heart size={12}/></button></footer></> }</main></div>
 {isStudent&&!activeGame&&<nav className="mobile-dock" aria-label="Navegação rápida"><button className={section==="dashboard"?"is-active":""} aria-current={section==="dashboard"?"page":undefined} onClick={()=>navigate("dashboard")}><Home size={22}/><span>Início</span></button><button className={section==="missions"?"is-active":""} aria-current={section==="missions"?"page":undefined} onClick={()=>navigate("missions")}><Flag size={22}/><span>Da turma{pendingTasks.length>0?' · '+pendingTasks.length:''}</span></button><button className={section==="worlds"?"is-active":""} aria-current={section==="worlds"?"page":undefined} onClick={()=>{setWorldFilter(0);navigate("worlds");}}><Map size={22}/><span>Ilhas</span></button><button onClick={()=>setMobileOpen(true)}><Menu size={22}/><span>Mais opções</span></button></nav>}
 {isStudent&&!activeGame&&<LumiTutor key={data.session.userId+':'+section} sound={data.settings.sound} reducedMotion={data.settings.reducedMotion} allowMicrophone={Boolean(student?.consentAudio)} topic={section==='computational'?'computational':undefined} open={lumiOpen} onOpen={()=>setLumiOpen(true)} onClose={closeLumi}/>}
 {toast&&<div className="toast" role="status"><Sparkles size={18}/>{toast}<button aria-label="Fechar aviso" onClick={()=>setToast('')}><X size={16}/></button></div>}
 {modal==='guide'&&<UsageGuide role={data.session.role} onClose={openClose} onNavigate={target=>{setModal('');navigate(target);}} onSettings={()=>setModal('preferences')}/>}
 {modal==='preferences'&&<Modal title="Aprender do seu jeito" onClose={openClose}><p className="muted">Pequenos ajustes para deixar sua aventura mais confortável.</p><div className="setting-row"><div><strong><Volume2 size={18}/> Sons e leitura das instruções</strong><span>Ouça a Lumi com pausas suaves e uma leitura acolhedora.</span></div><button className={`toggle ${data.settings.sound?'on':''}`} role="switch" aria-checked={data.settings.sound} aria-label="Ativar sons" onClick={()=>void setting({sound:!data.settings.sound})}><span/></button></div><div className="voice-preview"><SpeechButton text={LUMI_PREVIEW} enabled={data.settings.sound} options={lumiVoice} label="Experimentar a voz"/><p>A Lumi tem uma voz de IA suave e acolhedora. A voz padrão acompanha você nas atividades e na conversa. Toque novamente para parar.</p></div><div className="setting-row"><div><strong><Sun size={18}/> Mais contraste</strong><span>Destaque textos e contornos.</span></div><button className={`toggle ${contrast?'on':''}`} role="switch" aria-checked={contrast} aria-label="Ativar alto contraste" onClick={()=>setContrast(!contrast)}><span/></button></div><div className="setting-row"><div><strong><Sparkles size={18}/> Menos movimento</strong><span>Uma experiência mais tranquila.</span></div><button className={`toggle ${data.settings.reducedMotion?'on':''}`} role="switch" aria-checked={data.settings.reducedMotion} aria-label="Reduzir animações" onClick={()=>void setting({reducedMotion:!data.settings.reducedMotion})}><span/></button></div><label className="font-setting"><strong>Tamanho das letras</strong><select value={data.settings.fontScale} onChange={e=>void setting({fontScale:Number(e.target.value)})}><option value={1}>Confortável</option><option value={1.15}>Grande</option><option value={1.3}>Bem grande</option></select></label><p className="info-box">Use Tab para navegar e Enter para escolher. As atividades não têm limite obrigatório de tempo.</p></Modal>}
 {modal==='profile'&&<Modal title="Minha conta" onClose={openClose}><div className="profile-modal-user"><span className="avatar">{avatar}</span><div><h3>{data.session.name}</h3><p>{data.session.institutionName}</p></div></div>{isStudent&&<button className="btn btn-secondary full-width profile-avatar-action" onClick={()=>setModal('avatar')}>Escolher meu personagem <Sparkles size={17}/></button>}{data.session.isDemo?<><p className="info-box">Demonstração com personagens fictícios. Explore as áreas para conhecer a plataforma.</p><div className="role-options">{(['student','teacher','guardian','admin'] as Role[]).map(role=><button className={data.session.role===role?'selected':''} key={role} onClick={()=>void switchRole(role)}><span>{role==='student'?'🎒':role==='teacher'?'📚':role==='guardian'?'💛':'🏫'}</span><strong>{roleLabels[role]}</strong>{data.session.role===role&&<Check size={16}/>}</button>)}</div><button className="btn btn-primary full-width" onClick={()=>window.location.assign('/login')}>Entrar na minha conta <ArrowRight size={16}/></button></>:<><p className="badge">{roleLabels[data.session.role]}</p>{data.session.email&&<button className="btn btn-secondary full-width" onClick={()=>setModal('password')}>Alterar senha</button>}<button className="btn btn-secondary full-width" onClick={async()=>{try{await act({action:'logout'});setSection('dashboard');setModal('');}catch(e){tell((e as Error).message);}}}>Sair da conta</button></>}</Modal>}
 {modal==='password'&&<Modal title="Alterar senha" onClose={openClose}><ChangePassword onAction={act} onDone={()=>{setModal('');tell('Senha alterada com sucesso.');}}/></Modal>}
 {modal==='avatar'&&<Modal title="Quem vai nessa aventura?" onClose={openClose}><p className="muted">Escolha seu companheiro de descobertas neste dispositivo.</p><div className="avatar-picker">{avatarOptions.map(a=><button className={avatar===a?'selected':''} onClick={()=>{setAvatar(a);}} key={a} aria-label={`Avatar ${a}`} aria-pressed={avatar===a}>{a}</button>)}</div><button className="btn btn-primary full-width" onClick={openClose}>Pronto para explorar! <Check size={17}/></button></Modal>}
 {modal==='notifications'&&<Modal title="Novidades da sua aventura" onClose={openClose}>{data.notifications.length?data.notifications.map(n=><div className="notification-item" key={n.id}><span className="mission-icon"><Bell size={18}/></span><div><h3>{n.title}</h3><p>{n.text}</p><small>{new Date(n.createdAt).toLocaleDateString('pt-BR')}</small></div></div>):<div className="empty-state"><Bell size={32}/><h3>Tudo em dia!</h3><p>Novas missões e avisos aparecerão aqui.</p></div>}</Modal>}
 {modal==='install'&&<Modal title="Leve a Letria com você" onClose={openClose}><div className="install-art"><BookOpen size={46}/></div><p>Adicione a Letria à tela inicial para abrir sua aventura como um aplicativo.</p><ol className="install-steps"><li>No Android ou computador, abra o menu do navegador e escolha <strong>Instalar aplicativo</strong>.</li><li>No iPhone ou iPad, abra no Safari, toque em <strong>Compartilhar</strong> e depois <strong>Adicionar à Tela de Início</strong>.</li><li>No Início, abra <strong>Quero usar sem internet</strong> e prepare suas atividades enquanto estiver conectado.</li></ol><button className="btn btn-primary full-width" onClick={openClose}>Entendi <Check size={16}/></button></Modal>}
 {modal==='about'&&<Modal title="Aprender com alegria e cuidado" onClose={openClose}><p>A Letria transforma a alfabetização em uma jornada de descobertas: letras, sons, sílabas, palavras, frases e histórias.</p><div className="about-principles"><p><Heart/> Seu ritmo é respeitado. Sem punições por errar.</p><p><ShieldCheck/> Evidências de aprendizagem orientam o avanço.</p><p><GraduationCap/> O professor acompanha e interpreta os resultados.</p><p><Users/> Cooperação e evolução pessoal vêm primeiro.</p></div>{isStudent&&<button className="btn btn-primary full-width" onClick={diagnostic}>Fazer minha primeira descoberta <ArrowRight size={17}/></button>}</Modal>}
 </div>;
}
