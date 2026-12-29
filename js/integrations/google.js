/* Google backend adapter.
 * The business owner must explicitly authorise the Google OAuth flow.
 * Do not put client secrets or service-account keys in this browser application.
 * A production provisioning service must create/assign the business spreadsheet and
 * Apps Script deployment, then save only the resulting Web App URL here.
 */
const GoogleBackend = {
  /* mwakete.com's own Apps Script is not a private backend: it cannot keep this shop's records. */
  isMarketplace(url){
    const id=(u)=>(/\/macros\/s\/([\w-]+)/.exec(String(u||""))||[])[1]||"";
    return !!id(url) && typeof MWAKETE_API_URL!=="undefined" && id(url)===id(MWAKETE_API_URL);
  },
  async configure(webAppUrl){
    const u=new URL(webAppUrl);
    if(u.protocol!=="https:" || u.hostname!=="script.google.com") throw new Error("Enter a valid HTTPS Google Apps Script Web App URL.");
    if(this.isMarketplace(u.href)) throw new Error("That is mwakete.com's own address, not your Google backend. Leave the box empty and use a cloud account.");
    await POSDB.put("settings",{key:"apiUrl",value:u.href});
  },
  async sync(payload){
    const setting=await POSDB.get("settings","apiUrl");
    if(!setting?.value || this.isMarketplace(setting.value)) return {configured:false};
    // Apps Script web apps commonly require no-cors for simple POST from browsers.
    // no-cors responses are opaque, so this adapter intentionally does not mark sales
    // synced on an opaque response. Use the documented authenticated relay/CORS endpoint.
    const response=await fetch(setting.value,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(payload),redirect:"follow"});
    if(!response.ok) throw new Error("Google backend returned HTTP "+response.status);
    return await response.json();
  }
};