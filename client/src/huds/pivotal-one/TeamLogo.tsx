import type {HudProps} from '@/huds/registry';
import LogoImage from '@/components/overlay/LogoImage';

type Props={match:HudProps['match'];team:number;settings:Record<string,string>};

export default function TeamLogo({match,team,settings}:Props){
  const url=team===0?match.team1_logo_url:match.team2_logo_url;
  if(settings.show_team_logos==='false'||typeof url!=='string'||!url)return null;
  return <LogoImage className="team-logo" url={url}/>;
}
