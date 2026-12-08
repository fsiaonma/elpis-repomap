// Values come from the environment; see .env.example.
module.exports = {
  port: Number(process.env.PORT || 3000),
  adminToken: process.env.ADMIN_TOKEN || '',
};
