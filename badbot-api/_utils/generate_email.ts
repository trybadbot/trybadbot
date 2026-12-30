export function generateTransferHtml(oldUser: any, newUser: any, code: string) {
    return `
    <head>
    <meta http-equiv="Content-Type" content="text/html charset=UTF-8" />
  </head>
  <body
    style="display:flex;flex-direction:column;justify-content:center;background-color:#292930;padding:40px 0;font-family:&#x27;Open Sans&#x27;, sans-serif">
    <table align="center" role="presentation" cellSpacing="0" cellPadding="0" border="0" width="100%"
       style="max-width:37.5em;background-color:#1F1F25;border:1px solid #393943;border-radius:6px;padding:20px;width:465px">
       <tr style="width:100%">
          <td>
             <table style="display:block;margin-left:auto;margin-right:auto;width:28%" align="center" border="0"
                cellPadding="0" cellSpacing="0" role="presentation" width="100%">
                <tbody>
                   <tr>
                      <td><img alt="invited you to"
                         src="https://i.imgur.com/TSSDGvI.png"
                         width="111.26" height="30.86"
                         style="display:block;outline:none;border:none;text-decoration:none" /></td>
                   </tr>
                </tbody>
             </table>
             <hr style="width:100%;border:none;border-top:1px solid #292930;margin:20px 0 20px 0" />
             <h1 style="color:#FFFFFF;font-size:24px;font-weight:normal;margin:8px 0 24px 0;padding:0">Confirm your
                email address
             </h1>
             <p style="font-size:14px;line-height:24px;margin:16px 0;color:#9292A0">Almost done, <strong
                style="color:#FFFFFF">${newUser.name}</strong>!</p>
             <p style="font-size:14px;line-height:24px;margin:16px 0;color:#9292A0">Please enter the code below to
                confirm that <strong style="color:#FFFFFF">${oldUser.name}#${String(oldUser.discriminator).padStart(
                4,
                "0"
                )}</strong> is the account that you are trying to
                transfer data from.
             </p>
             <table align="center" border="0" cellPadding="0" cellSpacing="0" role="presentation" width="100%">
                <tbody>
                   <tr>
                      <td>
                         <table width="100%" align="center" role="presentation" cellSpacing="0" cellPadding="0"
                            border="0">
                            <tbody style="width:100%">
                               <tr style="width:100%">
                                  <td align="right"
                                     style="display:flex;flex-direction:row;padding-top:12px;padding-bottom:12px;padding-left:9px;padding-right:16px;border:1px dashed #393943;border-radius:4px;color:white;margin:12px">
                                     <img src=${oldUser.avatar}
                                        width="64" height="64"
                                        style="display:block;outline:none;border:none;text-decoration:none;border-radius:100%;width:41px;height:41px" />
                                     <p
                                        style="font-size:14px;line-height:24px;margin:16px 0;margin-top:auto;margin-bottom:auto;padding-left:12px">
                                        ${oldUser.name}#${String(oldUser.discriminator).padStart(4, "0")}
                                     </p>
                                  </td>
                                  <td align="center"><img alt="invited you to"
                                     src="https://i.imgur.com/E4ZRUNW.png"
                                     width="12" height="9"
                                     style="display:block;outline:none;border:none;text-decoration:none" />
                                  </td>
                                  <td align="left"
                                     style="display:flex;flex-direction:row;padding-top:12px;padding-bottom:12px;padding-left:9px;padding-right:16px;background-color:#292930;border-radius:4px;color:white;margin:12px">
                                     <img src=${newUser.avatar}
                                        width="64" height="64"
                                        style="display:block;outline:none;border:none;text-decoration:none;border-radius:100%;width:41px;height:41px" />
                                     <p
                                        style="font-size:14px;line-height:24px;margin:16px 0;margin-top:auto;margin-bottom:auto;padding-left:12px">
                                        ${newUser.name}#${String(newUser.discriminator).padStart(4, "0")}
                                     </p>
                                  </td>
                               </tr>
                            </tbody>
                         </table>
                      </td>
                   </tr>
                </tbody>
             </table>
             <table align="center" border="0" cellPadding="0" cellSpacing="0" role="presentation" width="100%">
                <tbody>
                   <tr>
                      <td>
                         <p
                            style="font-size:24px;line-height:24px;margin:16px 0;background-color:#292930;border-radius:5px;border:1px solid #393943;color:#FFFFFF;font-weight:700;text-align:center;padding:16px 24px 16px 24px;width:auto">
                            ${code}
                         </p>
                      </td>
                   </tr>
                </tbody>
             </table>
             <hr style="width:100%;border:none;border-top:1px solid #292930;margin:26px 0" />
             <p style="font-size:14px;line-height:24px;margin:16px 0;color:#70707C">You’re receiving this email
                because you recently started a data transfer. If this wasn’t you, please ignore this email.
             </p>
             <hr style="width:100%;border:none;border-top:1px solid #292930;margin:26px 0" />
             <table
                style="display:flex;flex-direction:column;justify-content:center;align-items:center;margin-top:20px;margin:20px auto 0 auto;width:400px"
                align="center" border="0" cellPadding="0" cellSpacing="0" role="presentation" width="100%">
                <tbody>
                   <tr>
                      <td>
                         <p
                            style="font-size:12px;line-height:24px;margin:8px 0 0 0;text-align:center;color:rgb(102,102,102);width:400px">
                            <a target="_blank" style="color:#067df7;text-decoration:none;margin:0 40px 0 0"
                               href="https://probot.io/terms-of-use">Terms
                            Of Use</a> • <a target="_blank"
                               style="color:#067df7;text-decoration:none;margin:0 40px"
                               href="https://probot.io/privacy-policy">Privacy Policy</a> • <a
                               target="_blank" style="color:#067df7;text-decoration:none;margin:0 0 0 40px"
                               href="mailto:hi@probot.io">Contact Us </a>
                         </p>
                         <table align="center" border="0" cellPadding="0" cellSpacing="0" role="presentation"
                            width="100%">
                            <tbody>
                               <tr>
                                  <td>
                                  <td
                                     style="color:#9292A0;display:flex;flex-direction:row;align-items:center;width:400px">
                                     <img alt="badbot logo"
                                        src="https://i.imgur.com/hiEFr0c.png"
                                        width="33" height="24.5"
                                        style="display:block;outline:none;border:none;text-decoration:none" />
                                     <p style="font-size:14px;line-height:24px;margin:16px 0"
                                        stye="[object Object]">© 2023 ProBot</p>
                                  </td>
                                  </td>
                               </tr>
                            </tbody>
                         </table>
                      </td>
                   </tr>
                </tbody>
             </table>
          </td>
       </tr>
    </table>
  </body>
    `;
  }