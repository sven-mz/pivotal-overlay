import ServerImage from '@/components/ServerImage';
import {getLogoFilter,getLogoUrl} from '@/utils/overlay';

/** Team logo on the dark panels of the overlay, which sets the variable when all logos share one color. */
export default function LogoImage({url,className}:{url:string;className?:string}) {
  return <ServerImage className={className} url={getLogoUrl(url)} style={{filter:`var(--team-logo-filter, ${getLogoFilter(url)||'none'})`}}/>;
}
