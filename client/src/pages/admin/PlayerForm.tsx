import { useParams, useSearchParams } from 'react-router-dom';
import type { Player, Team } from '@/types/catalog';
import { Field, FormPage, FormSection, ImageField } from '@/components/admin/form';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { ConfirmDialog } from '@/components/admin/page';
import { useRecord, useRows } from '@/hooks/useEntity';
import { playersApi, teamsApi } from '@/services/api';

const path = '/admin/players';
const read = (p: Player) => ({
  steam_id: p.steam_id || '', camera_url: p.camera_url || '', first_name: p.first_name, last_name: p.last_name, country: p.country || '',
  nickname: p.nickname, picture_url: p.picture_url || '', team_id: p.team_id?.toString() ?? '', is_coach: !!p.is_coach,
});

export default function PlayerForm() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const { value, change, page, save, question, ask } = useRecord(playersApi, 'player', path, id, () => ({
    steam_id: (!id && search.get('steam_id')) || '', camera_url: '', first_name: '', last_name: '', country: '',
    nickname: (!id && search.get('nickname')) || '', picture_url: '', team_id: '', is_coach: false,
  }), read);
  const teams = useRows<Team>(teamsApi, 'team').rows;
  const lost = !!value.team_id && !!teams && !teams.some((t) => String(t.id) === value.team_id);
  const shape = (v: typeof value) => ({ ...v, team_id: v.team_id || null });
  return (
    <FormPage title={id ? 'Edit ' + (value.nickname || 'player') : 'New player'} back={path} {...page} save={id ? 'Save player' : 'Create player'}
      onSave={() => save(shape)}>
      <FormSection title="Player" hint="The nickname is shown on the HUD.">
        <Field id="nickname" label="Nickname"><Input required value={value.nickname} onChange={(e) => change({ nickname: e.target.value })} placeholder="NAF" /></Field>
        <Field id="team_id" label="Team" hint={lost ? 'The chosen team was deleted. Choose another one.' : undefined}>
          <NativeSelect value={value.team_id} onChange={(e) => change({ team_id: e.target.value })}>
            <option value="">No team</option>{lost && <option value={value.team_id}>Deleted team</option>}{teams?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </NativeSelect>
        </Field>
        <div className="w-full" />
        <Field id="first_name" label="First name"><Input value={value.first_name} onChange={(e) => change({ first_name: e.target.value })} placeholder="Keith" /></Field>
        <Field id="last_name" label="Last name"><Input value={value.last_name} onChange={(e) => change({ last_name: e.target.value })} placeholder="Markovic" /></Field>
        <Field id="country" label="Country" hint="A two-letter code such as DK."><Input maxLength={64} value={value.country} onChange={(e) => change({ country: e.target.value })} placeholder="CA" /></Field>
        <label className="flex min-h-8 w-full items-center gap-2"><input id="is_coach" type="checkbox" className="size-4" checked={value.is_coach} onChange={(e) => change({ is_coach: e.target.checked })} />Coach, hidden from the HUD while on the server</label>
      </FormSection>
      <FormSection title="Game account" hint="Links the player to the CS2 game data.">
        <Field id="steam_id" label="Steam ID" hint="17 digits, starting with 765611."><Input required={!id} inputMode="numeric" pattern="765611[0-9]{11}" data-error="Use 17 digits, starting with 765611." value={value.steam_id} onChange={(e) => change({ steam_id: e.target.value.trim() })} placeholder="76561198012345678" /></Field>
      </FormSection>
      <FormSection title="Camera" hint="Optional. Shown without sound while this player is observed.">
        <Field id="camera_url" label="Camera address" hint="A VDO.Ninja view link, browser video or MJPEG (.mjpg, .mjpeg). Only use feeds you have permission for. The address can be read through the player API.">
          <Input type="url" data-error="Use a full address that starts with http:// or https://." value={value.camera_url} onChange={(e) => change({ camera_url: e.target.value })} placeholder="http://127.0.0.1:8080/player.mjpeg" /></Field>
      </FormSection>
      <FormSection title="Photo"><ImageField label="Photo" url={value.picture_url} onChange={(picture_url) => change({ picture_url })} /></FormSection>
      <ConfirmDialog open={!!question} onOpenChange={(on) => { if (!on) ask(undefined); }} title="Change a live match?" action="Save anyway" onConfirm={() => save(shape, true)}>{question}</ConfirmDialog>
    </FormPage>
  );
}
