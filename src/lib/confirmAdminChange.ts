export function confirmAdminChange(username: string, enable: boolean) {
  if (!username?.trim()) return false
  const roleChange = enable ? 'Member to Sub-admin' : 'Sub-admin to Member'
  const effect = enable
    ? 'This grants access to operator tools, including invitations and safety cases. They cannot change roles.'
    : 'This removes access to operator tools, including invitations and safety cases.'
  return window.confirm(`Change @${username} from ${roleChange}?\n\n${effect}`)
}
