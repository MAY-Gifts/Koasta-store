interface Env { DB: D1Database }
interface AppRow { name:string; category:string|null; short_description:string; platform:string; web_url:string|null; icon_key:string; status:string }
export const onRequestGet:PagesFunction<Env> = async ({env}) => {
  try {
    const {results=[]} = await env.DB.prepare("SELECT a.name,c.name AS category,a.short_description,a.platform,a.web_url,a.icon_key,a.status FROM apps a LEFT JOIN categories c ON c.id=a.category_id WHERE a.is_published=1 ORDER BY a.featured DESC,a.name ASC").all<AppRow>();
    return Response.json({apps:results.map(a=>({name:a.name,category:a.category||"Other",description:a.short_description,platform:a.platform,url:a.web_url||"#",status:a.status==="available"?"Web app":"Coming soon",initial:a.name.slice(0,1).toUpperCase(),kind:a.icon_key||"app"}))},{headers:{"Cache-Control":"public, max-age=60, s-maxage=300"}});
  } catch { return Response.json({error:"Catalogue temporarily unavailable"},{status:503}); }
};
