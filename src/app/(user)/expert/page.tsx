import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { loadExpertSpace } from '@/lib/experts/school';
import { ExpertSpaceView } from '@/components/user/portal/ExpertSpaceView';

export const dynamic = 'force-dynamic';

/** The client's own space as a directory expert: profile, enquiries, views. */
export default async function ExpertSpacePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const space = await loadExpertSpace(user.id);
  if (space === null) notFound();
  if (space === 'unavailable') {
    return (
      <div className="bg-white rounded-[22px] p-6 shadow-[0_1px_0_#e9e3f1] text-[#221a2e]">
        <h1 className="m-0 font-rubik font-bold text-[22px]">הפרופיל שלי במאגר</h1>
        <p className="text-[#73698a] mt-2 mb-0">לא הצלחנו לטעון את הפרופיל כרגע. נסו לרענן את העמוד בעוד רגע.</p>
      </div>
    );
  }
  return <ExpertSpaceView space={space} />;
}
