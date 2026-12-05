using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PigeonWatch.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddUserBan : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "USER_BAN",
                columns: table => new
                {
                    ID = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    USER_ID = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ENDS_AT = table.Column<DateTime>(type: "datetime2", nullable: true),
                    REASON = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    BANNED_BY = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    LIFTED_AT = table.Column<DateTime>(type: "datetime2", nullable: true),
                    LIFTED_BY = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CREATE_USER = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    CREATE_DATE = table.Column<DateTime>(type: "datetime2", nullable: false),
                    UPDATE_USER = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    UPDATE_DATE = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_USER_BAN", x => x.ID);
                    table.ForeignKey(
                        name: "FK_USER_BAN_USER_ACCOUNT_BANNED_BY",
                        column: x => x.BANNED_BY,
                        principalTable: "USER_ACCOUNT",
                        principalColumn: "ID",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_USER_BAN_USER_ACCOUNT_LIFTED_BY",
                        column: x => x.LIFTED_BY,
                        principalTable: "USER_ACCOUNT",
                        principalColumn: "ID",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_USER_BAN_USER_ACCOUNT_USER_ID",
                        column: x => x.USER_ID,
                        principalTable: "USER_ACCOUNT",
                        principalColumn: "ID",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_USER_BAN_BANNED_BY",
                table: "USER_BAN",
                column: "BANNED_BY");

            migrationBuilder.CreateIndex(
                name: "IX_USER_BAN_LIFTED_BY",
                table: "USER_BAN",
                column: "LIFTED_BY");

            migrationBuilder.CreateIndex(
                name: "IX_USER_BAN_USER_ID_LIFTED_AT_ENDS_AT",
                table: "USER_BAN",
                columns: new[] { "USER_ID", "LIFTED_AT", "ENDS_AT" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "USER_BAN");
        }
    }
}
