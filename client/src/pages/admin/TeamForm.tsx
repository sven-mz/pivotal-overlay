import { useParams } from 'react-router-dom';
import type { Team } from '@/types/catalog';
import { Field, FormPage, FormSection, ImageField } from '@/components/admin/form';
import { Input } from '@/components/ui/input';
import { useRecord } from '@/hooks/useEntity';
import { teamsApi } from '@/services/api';

const path = '/admin/teams';
const read = (t: Team) => ({ name: t.name, short_name: t.short_name, logo_url: t.logo_url || '' });

export default function TeamForm() {
  const { id } = useParams();
  const { value, change, page, save } = useRecord(teamsApi, 'team', path, id, { name: '', short_name: '', logo_url: '' }, read);
  return (
    <FormPage title={id ? 'Edit team' : 'New team'} back={path} {...page} save={id ? 'Save team' : 'Create team'} onSave={() => save()}>
      <FormSection title="Name" hint="The short name is used where the HUD has little room.">
        <Field id="name" label="Team name"><Input required value={value.name} onChange={(e) => change({ name: e.target.value })} placeholder="Team Liquid" /></Field>
        <Field id="short_name" label="Short name"><Input required value={value.short_name} onChange={(e) => change({ short_name: e.target.value })} placeholder="TL" /></Field>
      </FormSection>
      <FormSection title="Logo" hint="Shown on the HUD and in lists."><ImageField label="Logo" contain url={value.logo_url} onChange={(logo_url) => change({ logo_url })} /></FormSection>
    </FormPage>
  );
}
